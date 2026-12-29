/**
 * The same document as lib/adapters/json/file.js, kept in SQLite (ADR 0086).
 *
 * Every domain rule -- validation, links, refusals -- lives once, in
 * lib/adapters/json/index.js, and works on the whole document. This module
 * is the other place that document can live: one row per record, so a
 * write changes only the rows that changed, and every mutation is one
 * transaction -- read, change, write -- that another process cannot cut in
 * half. The file is `<DATA_DIR>/personalos.sqlite`.
 *
 * It exports what file.js exports to the adapter, with the same meaning:
 * readState, updateState, the backups, reset, move. Plain Node: it uses the
 * `node:sqlite` built into Node 22, no dependency.
 *
 * Tables:
 * - `meta(key, value)`: `schemaVersion`, and `shape` -- the document's
 *   top-level keys in order, each an `array`, a `map` (dailyLogs) or a
 *   single `value` (the profile).
 * - `records(collection, position, id, body)`: one row per array element or
 *   map entry, `body` its JSON; `id` the record's id (or the map's key).
 * - `search_index(kind, id, text)`: FTS5, what each searchable record says
 *   (lib/domain/search.js, ADR 0087), rebuilt for a kind whenever one of
 *   its rows changes, and whole when `meta.searchIndex` is behind.
 */

import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import path from 'node:path';

import { announceChange } from '../../changes.js';
import { env } from '../../config/env.js';
import {
  assertNothingElsewhere,
  assertShape,
  backupFolder,
  enqueue,
  listBackupFolders,
  moveDirectoryTo,
  readSeed,
  removeBackupFolders,
  seedPath,
} from '../json/file.js';
import { assertKnownVersion, migrate, migrationBackupPath, needsMigration } from '../json/migrations.js';
import { SEARCH_INDEX_VERSION, SEARCH_KINDS, ftsQuery, searchableText } from '../../domain/search.js';

export { listBackupFolders, readSeed, removeBackupFolders, seedPath };

/** @typedef {import('../json/file.js').PersonalOsState} PersonalOsState */
/** @typedef {import('node:sqlite').DatabaseSync} DatabaseSync */
/** @typedef {'array' | 'map' | 'value'} SectionKind */

const DATABASE_FILE = 'personalos.sqlite';

/** Sections stored as one row per key rather than one row in all. */
const MAP_SECTIONS = new Set(['dailyLogs']);

/** @returns {string} */
export function workingPath() {
  return path.resolve(process.cwd(), env.dataDir, DATABASE_FILE);
}

/**
 * `node:sqlite` without its one-line ExperimentalWarning on every start.
 * Loaded on first use, so the JSON storage never touches it.
 *
 * @returns {typeof import('node:sqlite')}
 */
function loadSqlite() {
  const original = process.emitWarning;
  process.emitWarning = /** @type {typeof process.emitWarning} */ (
    function (/** @type {any} */ warning, /** @type {any[]} */ ...rest) {
      const text = typeof warning === 'string' ? warning : warning?.message;
      if (typeof text === 'string' && text.startsWith('SQLite is an experimental')) return;
      return /** @type {any} */ (original).call(process, warning, ...rest);
    }
  );
  try {
    return /** @type {typeof import('node:sqlite')} */ (process.getBuiltinModule('node:sqlite'));
  } finally {
    process.emitWarning = original;
  }
}

/**
 * The open connections, by file, on globalThis for the reason the write
 * queue is there (file.js): Next loads this module more than once.
 */
const CONNECTIONS = Symbol.for('personalos.adapters.sqlite.connections');

/** @type {{ [CONNECTIONS]?: Map<string, DatabaseSync> }} */
const shared = /** @type {any} */ (globalThis);

/** @returns {DatabaseSync} */
function database() {
  const file = workingPath();
  const open = (shared[CONNECTIONS] ??= new Map());
  const existing = open.get(file);
  if (existing !== undefined && existing.isOpen) return existing;
  mkdirSync(path.dirname(file), { recursive: true });
  const { DatabaseSync } = loadSqlite();
  const db = new DatabaseSync(file);
  // Another process (a script beside `serve`) waits its turn instead of failing.
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS records (
      collection TEXT NOT NULL,
      position INTEGER NOT NULL,
      id TEXT,
      body TEXT NOT NULL,
      PRIMARY KEY (collection, position)
    ) WITHOUT ROWID;
    CREATE VIRTUAL TABLE IF NOT EXISTS search_index USING fts5(
      kind UNINDEXED,
      id UNINDEXED,
      text,
      tokenize = 'unicode61 remove_diacritics 2'
    );
  `);
  open.set(file, db);
  return db;
}

/** Closes the connection to this data directory's file, if one is open. */
export function closeDatabase() {
  const file = workingPath();
  const db = shared[CONNECTIONS]?.get(file);
  if (db !== undefined && db.isOpen) db.close();
  shared[CONNECTIONS]?.delete(file);
}

/**
 * The document as stored, or null when nothing was ever written.
 *
 * @param {DatabaseSync} db
 * @returns {PersonalOsState | null}
 */
function load(db) {
  const meta = new Map(
    /** @type {{ key: string, value: string }[]} */ (/** @type {unknown} */ (db.prepare('SELECT key, value FROM meta').all())).map((row) => [row.key, row.value])
  );
  const version = meta.get('schemaVersion');
  const shapeText = meta.get('shape');
  if (version === undefined || shapeText === undefined) return null;

  /** @type {[string, SectionKind][]} */
  const shape = JSON.parse(shapeText);
  /** @type {Record<string, any>} */
  const state = { schemaVersion: JSON.parse(version) };
  for (const [key, kind] of shape) state[key] = kind === 'array' ? [] : kind === 'map' ? {} : null;
  const kinds = new Map(shape);
  const rows = /** @type {{ collection: string, id: string | null, body: string }[]} */ (
    /** @type {unknown} */ (db.prepare('SELECT collection, id, body FROM records ORDER BY collection, position').all())
  );
  for (const row of rows) {
    const kind = kinds.get(row.collection);
    if (kind === 'array') state[row.collection].push(JSON.parse(row.body));
    else if (kind === 'map') state[row.collection][/** @type {string} */ (row.id)] = JSON.parse(row.body);
    else if (kind === 'value') state[row.collection] = JSON.parse(row.body);
  }
  return /** @type {PersonalOsState} */ (state);
}

/** @type {ReadonlySet<string>} */
const SEARCHABLE = new Set(SEARCH_KINDS);

/**
 * Rewrites what the index holds for one kind of record.
 *
 * @param {DatabaseSync} db
 * @param {string} kind one of SEARCH_KINDS
 * @param {unknown} records the document's collection
 * @returns {void}
 */
function reindex(db, kind, records) {
  db.prepare('DELETE FROM search_index WHERE kind = ?').run(kind);
  if (!Array.isArray(records)) return;
  const insert = db.prepare('INSERT INTO search_index (kind, id, text) VALUES (?, ?, ?)');
  for (const record of records) {
    if (typeof record?.id !== 'string') continue;
    const said = searchableText(/** @type {import('../../domain/search.js').SearchKind} */ (kind), record);
    if (said !== '') insert.run(kind, record.id, said);
  }
}

/**
 * Writes the document, touching only the rows that differ from what is
 * stored, and the search index for each kind that changed -- every kind
 * when `reindexAll`. The caller holds a transaction.
 *
 * @param {DatabaseSync} db
 * @param {PersonalOsState} state
 * @param {{ reindexAll?: boolean }} [options]
 * @returns {void}
 */
function save(db, state, { reindexAll = false } = {}) {
  /** @type {Record<string, unknown>} */
  const document = /** @type {any} */ (state);
  /** @type {[string, SectionKind][]} */
  const shape = Object.keys(document)
    .filter((key) => key !== 'schemaVersion')
    .map((key) => [key, Array.isArray(document[key]) ? 'array' : MAP_SECTIONS.has(key) ? 'map' : 'value']);

  const setMeta = db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value');
  setMeta.run('schemaVersion', JSON.stringify(document.schemaVersion ?? null));
  setMeta.run('shape', JSON.stringify(shape));

  /** @type {Map<string, { id: string | null, body: string }[]>} */
  const stored = new Map();
  const rows = /** @type {{ collection: string, position: number, id: string | null, body: string }[]} */ (
    /** @type {unknown} */ (db.prepare('SELECT collection, position, id, body FROM records ORDER BY collection, position').all())
  );
  for (const row of rows) {
    const list = stored.get(row.collection) ?? [];
    list[row.position] = { id: row.id, body: row.body };
    stored.set(row.collection, list);
  }

  const upsert = db.prepare(
    'INSERT INTO records (collection, position, id, body) VALUES (?, ?, ?, ?) ' +
      'ON CONFLICT (collection, position) DO UPDATE SET id = excluded.id, body = excluded.body'
  );
  const trim = db.prepare('DELETE FROM records WHERE collection = ? AND position >= ?');
  const drop = db.prepare('DELETE FROM records WHERE collection = ?');

  for (const [key, kind] of shape) {
    const value = document[key];
    /** @type {[string | null, string][]} */
    const wanted =
      kind === 'array'
        ? /** @type {any[]} */ (value).map((record) => [typeof record?.id === 'string' ? record.id : null, JSON.stringify(record)])
        : kind === 'map'
          ? Object.entries(/** @type {object} */ (value)).map(([id, record]) => [id, JSON.stringify(record)])
          : [[null, JSON.stringify(value)]];
    const before = stored.get(key) ?? [];
    let changed = before.length !== wanted.length;
    wanted.forEach(([id, body], position) => {
      const old = before[position];
      if (old === undefined || old.id !== id || old.body !== body) {
        upsert.run(key, position, id, body);
        changed = true;
      }
    });
    if (before.length > wanted.length) trim.run(key, wanted.length);
    if (SEARCHABLE.has(key) && (changed || reindexAll)) reindex(db, key, value);
  }
  const keep = new Set(shape.map(([key]) => key));
  for (const collection of stored.keys()) if (!keep.has(collection)) drop.run(collection);
  setMeta.run('searchIndex', String(SEARCH_INDEX_VERSION));
}

/**
 * The searchable records whose text holds every term (ADR 0087).
 *
 * @param {readonly string[]} terms from parseQuery, at least one
 * @returns {Promise<{ kind: string, id: string }[]>}
 */
export async function searchIds(terms) {
  return enqueue(async () => {
    await prepare();
    return /** @type {{ kind: string, id: string }[]} */ (
      /** @type {unknown} */ (database().prepare('SELECT kind, id FROM search_index WHERE search_index MATCH ?').all(ftsQuery(terms)))
    );
  });
}

/**
 * Runs `work` in one write transaction: rolled back on a throw, so a
 * refused mutation leaves nothing behind.
 *
 * @template T
 * @param {DatabaseSync} db
 * @param {() => T} work
 * @returns {T}
 */
function transaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/**
 * Starts the document from the seed when the database is empty, migrates it
 * when it is behind, and checks its shape -- the steps file.js's read takes.
 * Inside the queue.
 *
 * @returns {Promise<void>}
 */
async function prepare() {
  const db = database();
  const state = load(db);
  if (state === null) {
    await assertNothingElsewhere('sqlite');
    const seed = await readSeed();
    transaction(db, () => {
      if (load(db) === null) save(db, seed, { reindexAll: true });
    });
    announceChange();
    return;
  }
  assertKnownVersion(state, workingPath());
  if (!needsMigration(state)) {
    assertShape(state, workingPath());
    const indexed = /** @type {{ value: string } | undefined} */ (db.prepare("SELECT value FROM meta WHERE key = 'searchIndex'").get());
    if (indexed?.value !== String(SEARCH_INDEX_VERSION)) transaction(db, () => save(db, state, { reindexAll: true }));
    return;
  }
  // As file.js does: the old document is kept aside before it is rewritten.
  copyInto(db, migrationBackupPath(workingPath(), state.schemaVersion ?? 1));
  const migrated = migrate(state);
  assertShape(migrated, workingPath());
  transaction(db, () => save(db, migrated, { reindexAll: true }));
  announceChange();
}

/**
 * A whole, consistent copy of the database at `target`, which must not exist.
 *
 * @param {DatabaseSync} db
 * @param {string} target
 * @returns {void}
 */
function copyInto(db, target) {
  db.prepare('VACUUM INTO ?').run(target);
}

/** @returns {Promise<PersonalOsState>} */
export async function readState() {
  return enqueue(async () => {
    await prepare();
    return /** @type {PersonalOsState} */ (load(database()));
  });
}

/**
 * @template T
 * @param {(state: PersonalOsState) => T} mutate
 * @returns {Promise<T>}
 */
export async function updateState(mutate) {
  return enqueue(async () => {
    await prepare();
    const db = database();
    const result = transaction(db, () => {
      const state = /** @type {PersonalOsState} */ (load(db));
      const value = mutate(state);
      save(db, state);
      return value;
    });
    announceChange();
    return result;
  });
}

/**
 * Replaces the whole document -- the conversion's write (ADR 0086). Inside
 * the queue, refused when the database already holds a document.
 *
 * @param {PersonalOsState} state
 * @returns {Promise<void>}
 */
export async function writeFreshState(state) {
  return enqueue(async () => {
    const db = database();
    transaction(db, () => {
      if (load(db) !== null) throw new Error(workingPath() + ' already holds data');
      save(db, state, { reindexAll: true });
    });
  });
}

/**
 * Whether the database file holds a document. Opens nothing new when the
 * file is absent.
 *
 * @returns {Promise<boolean>}
 */
export async function hasDocument() {
  if (!existsSync(workingPath())) return false;
  return enqueue(async () => load(database()) !== null);
}

/**
 * @template T
 * @param {string} label
 * @param {(state: PersonalOsState) => T} mutate
 * @returns {Promise<{ backupPath: string, result: T }>}
 */
export async function updateStateWithBackup(label, mutate) {
  return enqueue(async () => {
    await prepare();
    const db = database();
    const backupPath = copyAside(db, label);
    const result = transaction(db, () => {
      const state = /** @type {PersonalOsState} */ (load(db));
      const value = mutate(state);
      save(db, state);
      return value;
    });
    announceChange();
    return { backupPath, result };
  });
}

/**
 * @param {string} label
 * @returns {Promise<string>}
 */
export async function backupState(label) {
  return enqueue(async () => {
    await prepare();
    return copyAside(database(), label);
  });
}

/**
 * @param {DatabaseSync} db
 * @param {string} label
 * @returns {string}
 */
function copyAside(db, label) {
  if (!/^[a-z0-9-]+$/.test(label)) throw new Error('a backup label is lowercase letters, digits and dashes, received ' + JSON.stringify(label));
  const backupPath = workingPath() + '.' + label + '-' + randomUUID() + '.backup';
  copyInto(db, backupPath);
  return backupPath;
}

/**
 * @param {string} destination
 * @param {string} folderName
 * @param {{ key?: string | null }} [options]
 * @returns {Promise<void>}
 */
export async function backupTo(destination, folderName, options = {}) {
  return backupFolder(destination, folderName, async (staging) => {
    await prepare();
    copyInto(database(), path.join(staging, DATABASE_FILE));
  }, options);
}

/** @returns {Promise<string | null>} */
export async function resetState() {
  const seed = await readSeed();
  return enqueue(async () => {
    const db = database();
    const had = load(db) !== null;
    const backupPath = had ? workingPath() + '.reset-' + randomUUID() + '.backup' : null;
    if (backupPath !== null) copyInto(db, backupPath);
    transaction(db, () => {
      db.exec('DELETE FROM records; DELETE FROM meta; DELETE FROM search_index;');
      save(db, seed, { reindexAll: true });
    });
    announceChange();
    return backupPath;
  });
}

/**
 * @param {string} destination
 * @param {{ write: boolean }} options
 * @returns {Promise<{ from: string, to: string, entries: string[] }>}
 */
export async function moveDataTo(destination, { write }) {
  return moveDirectoryTo(destination, { write, document: workingPath(), beforeCopy: closeDatabase });
}

/**
 * Puts the database aside under a new name, closing it first, so nothing
 * reads it as the data again -- after it was converted (ADR 0086).
 *
 * @returns {Promise<string>} where it went
 */
export async function putDocumentAside() {
  return enqueue(async () => {
    closeDatabase();
    const aside = workingPath() + '.converted-' + randomUUID() + '.backup';
    await rename(workingPath(), aside);
    return aside;
  });
}

/**
 * Removes the database file, closing it first: a conversion that failed its
 * check leaves nothing half made (ADR 0086).
 *
 * @returns {Promise<void>}
 */
export async function removeDatabase() {
  return enqueue(async () => {
    closeDatabase();
    await rm(workingPath(), { force: true });
  });
}
