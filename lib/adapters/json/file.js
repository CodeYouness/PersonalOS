/**
 * Reading and writing the single JSON document behind the local path.
 *
 * Two files, and the second one is the point: data/seed.json is the starting
 * state and is never written to, data/personalos.json is your life. Deleting
 * the second restores the first -- a destructive factory reset back to the
 * demo content, not an undo of whatever you last did. That property is worth
 * protecting -- nothing here ever writes to the seed.
 *
 * Writes are atomic: a temporary file in the same directory, then a rename.
 * A crash halfway through leaves the previous document intact instead of a
 * truncated one, and on a system that holds your net worth "half written" is
 * not an acceptable state.
 *
 * Access is also serialised. Every mutation is a read-modify-write of the
 * whole document, so two of them overlapping in one process -- the capture
 * bar saving while a card refreshes -- would have the later read miss the
 * earlier write. They queue instead, reads included, because a read can write
 * too: it creates the document from the seed and it runs migrations. See
 * docs/decisions/0011.
 */

import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, cp, mkdir, readdir, readFile, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { announceChange } from '../../changes.js';
import { env } from '../../config/env.js';
import { parseBackupFolderName } from '../../domain/derive/backup-retention.js';
import { MANIFEST_FILE, SEALED_SUFFIX, createSealer, createUnsealer, fileDigest } from '../../seal.js';
import { CURRENT_SCHEMA_VERSION, assertKnownVersion, migrate, migrationBackupPath, needsMigration } from './migrations.js';

/**
 * The shape of the whole document. It is the JSON adapter's business and
 * nobody else's: a database adapter has no single document, which is exactly
 * why this typedef lives here and not in lib/domain.
 *
 * @typedef {object} PersonalOsState
 * @property {number} schemaVersion
 * @property {import('../../domain/types.js').Profile} profile
 * @property {import('../../domain/types.js').Task[]} tasks
 * @property {import('../../domain/types.js').Appointment[]} appointments
 * @property {import('../../domain/types.js').Person[]} people
 * @property {import('../../domain/types.js').Goal[]} goals
 * @property {import('../../domain/types.js').Link[]} links
 * @property {import('../../domain/types.js').Capture[]} captures
 * @property {import('../../domain/types.js').MemoryEntry[]} memory
 * @property {import('../../domain/types.js').JournalEntry[]} journal
 * @property {import('../../domain/types.js').Event[]} events
 * @property {import('../../domain/types.js').Review[]} reviews
 * @property {import('../../domain/types.js').ActionRecord[]} actions
 * @property {Record<string, import('../../domain/types.js').DailyLog>} dailyLogs
 * @property {import('../../domain/types.js').FinanceAccount[]} accounts
 * @property {import('../../domain/types.js').FinanceObservation[]} observations
 * @property {import('../../domain/types.js').Trade[]} trades
 * @property {import('../../domain/types.js').Price[]} prices
 * @property {import('../../domain/types.js').Transaction[]} transactions
 * @property {import('../../domain/types.js').NetWorthSnapshot[]} snapshots
 * @property {import('../../domain/types.js').SyncState[]} syncStates
 * @property {import('../../domain/types.js').Run[]} runs
 * @property {import('../../domain/types.js').Experiment[]} experiments
 * @property {import('../../domain/types.js').Commitment[]} commitments
 * @property {import('../../domain/types.js').Insight[]} insights
 * @property {import('../../domain/types.js').WellbeingCheck[]} wellbeing
 * @property {import('../../domain/types.js').VoiceNote[]} voiceNotes
 * @property {import('../../domain/types.js').ReadingSession[]} readingSessions
 */

const SEED_FILE = 'seed.json';
const WORKING_FILE = 'personalos.json';
const FINANCE_DIR = 'finance';
/** The voice notes' audio (ADR 0093): an original, so the backup takes it too. */
const VOICE_DIR = 'voice';
const MOVED_FILE = 'moved.json';
const CONVERTED_FILE = 'converted.json';

/** The seed the repository ships, beside the code. */
const REPOSITORY_SEED = path.join('data', SEED_FILE);

/**
 * The data directory, absolute. Resolved without naming the working
 * directory, which the build would otherwise trace as a whole.
 *
 * @returns {string}
 */
function dataDirectory() {
  return path.resolve(env.dataDir);
}

/**
 * The seed: the data directory's own when it has one -- the sandbox and the
 * tests put a seed there -- and the repository's otherwise, so a data
 * directory outside the repository needs nothing of the code (ADR 0085).
 *
 * @returns {string}
 */
export function seedPath() {
  const own = path.resolve(process.cwd(), env.dataDir, SEED_FILE);
  return existsSync(own) ? own : path.resolve(process.cwd(), REPOSITORY_SEED);
}

/**
 * Throws when the data was moved or converted away from here -- the step
 * that would otherwise follow is starting a fresh document from the seed, as
 * if the data were gone. `npm run data:move` leaves `moved.json` behind
 * (ADR 0085), `npm run data:convert-storage` leaves `converted.json` naming
 * the storage it went to (ADR 0086); a command that never saw the new
 * `DATA_DIR` or `PERSONALOS_STORAGE` stops here and says which to set.
 *
 * @param {'json' | 'sqlite'} storage the storage about to start fresh
 * @returns {Promise<void>}
 */
export async function assertNothingElsewhere(storage) {
  const dir = dataDirectory();
  const moved = await readMarker(MOVED_FILE);
  if (moved !== null) {
    const to = typeof moved.to === 'string' ? moved.to : '(unknown)';
    throw new Error('The data in ' + dir + ' was moved to ' + to + '. Set DATA_DIR=' + to + ' in .env.local; nothing was created here.');
  }
  const converted = await readMarker(CONVERTED_FILE);
  if (converted !== null && converted.to !== storage) {
    throw new Error(
      'The data in ' + dir + ' was converted to ' + String(converted.to) + ' storage. Set PERSONALOS_STORAGE=' +
        String(converted.to) + ' in .env.local; nothing was created here.'
    );
  }
}

/**
 * @param {string} name
 * @returns {Promise<Record<string, unknown> | null>}
 */
async function readMarker(name) {
  try {
    const marker = JSON.parse(await readFile(path.join(dataDirectory(), name), 'utf8'));
    return typeof marker === 'object' && marker !== null ? marker : {};
  } catch (error) {
    if (isMissingFile(error)) return null;
    throw error;
  }
}

/**
 * Leaves the marker that says which storage the data now lives in
 * (ADR 0086).
 *
 * @param {'json' | 'sqlite'} storage
 * @returns {Promise<void>}
 */
export async function writeConvertedMarker(storage) {
  const file = path.join(dataDirectory(), CONVERTED_FILE);
  await writeFile(file, JSON.stringify({ to: storage, convertedAt: new Date().toISOString() }, null, 2) + '\n', 'utf8');
}

/** @returns {string} */
export function workingPath() {
  return path.resolve(process.cwd(), env.dataDir, WORKING_FILE);
}

/**
 * The pristine starting state. Read-only by contract.
 *
 * @returns {Promise<PersonalOsState>}
 */
export async function readSeed() {
  const seed = parse(await readFile(seedPath(), 'utf8'), seedPath());
  // The seed ships at the current version. If either of these throws, the
  // seed and the code have drifted apart and one of them is wrong.
  if (needsMigration(seed)) {
    throw new Error(
      'data/seed.json is at schema version ' +
        String(seed.schemaVersion ?? 1) +
        ' but the code expects ' +
        String(CURRENT_SCHEMA_VERSION) +
        '. The seed is versioned with the code and should never be behind it.'
    );
  }
  assertKnownVersion(seed, seedPath());
  assertShape(seed, seedPath());
  return seed;
}

/**
 * The working document, created from the seed the first time it is missing.
 *
 * @returns {Promise<PersonalOsState>}
 */
export async function readState() {
  return enqueue(loadState);
}

/**
 * The read itself, without the queue -- because it can write, and because
 * `updateState` calls it while already holding the queue.
 *
 * Creating the document from the seed and running a migration are both
 * writes, and a write that skipped the queue could land on top of a mutation
 * that had already been saved. On a fresh install that is one page load
 * racing one capture, which is exactly the loss this queue exists to stop.
 *
 * @returns {Promise<PersonalOsState>}
 */
async function loadState() {
  /** @type {PersonalOsState} */
  let state;
  try {
    state = parse(await readFile(workingPath(), 'utf8'), workingPath());
  } catch (error) {
    if (!isMissingFile(error)) throw error;
    await assertNothingElsewhere('json');
    const seed = await readSeed();
    await writeState(seed);
    return seed;
  }

  assertKnownVersion(state, workingPath());

  if (!needsMigration(state)) {
    assertShape(state, workingPath());
    return state;
  }

  // A copy of the old document is kept beside the new one before anything is
  // rewritten. Migrations are tested and idempotent, but this file is
  // somebody's life and a backup costs one syscall.
  const target = workingPath();
  await copyFile(target, migrationBackupPath(target, state.schemaVersion ?? 1));
  const migrated = migrate(state);
  assertShape(migrated, workingPath());
  await writeState(migrated);
  return migrated;
}

/**
 * @param {PersonalOsState} state
 * @returns {Promise<void>}
 */
export async function writeState(state) {
  const target = workingPath();
  // Unique per write, not per process. A name shared by two overlapping
  // writes means one of them renames a path the other has already moved away.
  // A counter would be unique only within one module instance; a uuid is
  // unique across every instance and every process.
  const temporary = target + '.' + randomUUID() + '.tmp';
  await writeFile(temporary, JSON.stringify(state, null, 2) + '\n', 'utf8');
  try {
    await rename(temporary, target);
  } catch (error) {
    // Unique names mean a failed rename leaves a whole copy of the document
    // behind. Clearing it is best effort: the rename failure is what the
    // caller needs to see, and a failed cleanup must not replace it.
    await unlink(temporary).catch(() => undefined);
    throw error;
  }
  // Only after the rename: a write that failed announces nothing (#293).
  announceChange();
}

/**
 * The tail of the queue, held on globalThis rather than in a module variable.
 *
 * Next.js bundles server code more than once -- the rsc, ssr and route layers
 * each get their own instance of this module, and `next dev` replaces them on
 * every edit. A queue in a module variable would then be one queue per bundle,
 * which serialises nothing. A well-known symbol is the same object for all of
 * them.
 */
const TAIL = Symbol.for('personalos.adapters.json.writeQueue');

/** @type {{ [TAIL]?: Promise<unknown> }} */
const shared = /** @type {any} */ (globalThis);

/**
 * Runs `work` after everything already queued, and never before.
 *
 * This is a queue, not a lock: there is nothing to acquire, nothing to
 * release and nothing to time out, so no path through it can leave the
 * document locked. It serialises this process only -- a second process
 * writing the same file is out of scope, and is the day to move to a
 * database rather than to invent a lock file.
 *
 * @template T
 * @param {() => Promise<T>} work
 * @returns {Promise<T>}
 */
export function enqueue(work) {
  const run = (shared[TAIL] ?? Promise.resolve()).then(work);
  // The queue must keep moving after a failed write, and a rejection nobody
  // handles is the caller's to see, not the next writer's.
  shared[TAIL] = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

/**
 * Read, transform, write. Every mutation in the JSON adapter goes through
 * here, which keeps the read-modify-write window as small as one function.
 *
 * @template T
 * @param {(state: PersonalOsState) => T} mutate returns what the caller needs
 * @returns {Promise<T>}
 */
export async function updateState(mutate) {
  return enqueue(async () => {
    const state = await loadState();
    const result = mutate(state);
    await writeState(state);
    return result;
  });
}

/**
 * The JSON file has no index: a search scans the document (ADR 0087).
 *
 * @returns {Promise<null>}
 */
export async function searchIds() {
  return null;
}

/**
 * Whether the working document exists.
 *
 * @returns {Promise<boolean>}
 */
export async function hasDocument() {
  return existsSync(workingPath());
}

/**
 * Writes a whole document where there is none -- the conversion's write
 * (ADR 0086). Refused when the working document exists.
 *
 * @param {PersonalOsState} state
 * @returns {Promise<void>}
 */
export async function writeFreshState(state) {
  return enqueue(async () => {
    if (existsSync(workingPath())) throw new Error(workingPath() + ' already holds data');
    await writeState(state);
  });
}

/**
 * Puts the working document aside under a new name, so nothing reads it as
 * the data again -- after it was converted (ADR 0086).
 *
 * @returns {Promise<string>} where it went
 */
export async function putDocumentAside() {
  return enqueue(async () => {
    const aside = workingPath() + '.converted-' + randomUUID() + '.backup';
    await rename(workingPath(), aside);
    return aside;
  });
}

/**
 * `updateState` for a change the user runs by hand against their whole data
 * file -- a cleanup, never a request from a screen. The document is copied
 * aside first, inside the same turn of the queue, so the backup is exactly
 * what the change started from. Named per run, like a reset's: a second run
 * must never overwrite the only copy of what the first one protected.
 *
 * @template T
 * @param {string} label names the backup, e.g. `demo-finance`
 * @param {(state: PersonalOsState) => T} mutate
 * @returns {Promise<{ backupPath: string, result: T }>}
 */
export async function updateStateWithBackup(label, mutate) {
  return enqueue(async () => {
    const state = await loadState();
    const backupPath = await copyAside(label);
    const result = mutate(state);
    await writeState(state);
    return { backupPath, result };
  });
}

/**
 * A copy of the working document beside it, taken inside the queue so it is
 * exactly what the next write starts from -- for a change the user runs by
 * hand that is made of many writes, such as the ledger import. Named per run,
 * like the other backups.
 *
 * @param {string} label names the backup, e.g. `ledger-import`
 * @returns {Promise<string>} where it landed
 */
export async function backupState(label) {
  return enqueue(async () => {
    await loadState();
    return copyAside(label);
  });
}

/**
 * The nightly backup (#288): the working document and the finance folder
 * copied into `<destination>/<folderName>`. The document is copied inside the
 * queue, so it is a whole document and never half of a write; the finance
 * folder is copied as it is. The copy is built in a staging folder and moved
 * into place last, so a failed run leaves the day's earlier copy untouched
 * and no half-made folder with the backup's name.
 *
 * @param {string} destination
 * @param {string} folderName a name `backupFolderName` made
 * @param {{ key?: string | null }} [options] the key to seal the copy with (ADR 0109); none, and it is copied in the clear
 * @returns {Promise<void>}
 */
export async function backupTo(destination, folderName, options = {}) {
  return backupFolder(destination, folderName, async (staging) => {
    await loadState();
    await copyFile(workingPath(), path.join(staging, WORKING_FILE));
  }, options);
}

/**
 * The nightly backup's folder, whatever the storage: `copyDocument` puts a
 * whole copy of the working document into the staging folder, inside the
 * write queue; the finance and voice folders are copied beside it.
 *
 * @param {string} destination
 * @param {string} folderName
 * @param {(staging: string) => Promise<void>} copyDocument
 * @param {{ key?: string | null }} [options] with a key, every file is sealed
 *   (lib/seal.js) and the folder holds only `*.sealed` files and a
 *   note on how to open them
 * @returns {Promise<void>}
 */
export async function backupFolder(destination, folderName, copyDocument, { key = null } = {}) {
  if (parseBackupFolderName(folderName) === null) throw new Error('not a backup folder name: ' + JSON.stringify(folderName));
  const seal = key === null ? null : await createSealer(key);
  await mkdir(destination, { recursive: true });
  const dataDir = path.resolve(/* turbopackIgnore: true */ process.cwd(), env.dataDir);
  const staging = path.join(destination, '.incoming-' + randomUUID());
  // A sealed backup is put together in the clear beside the data, never in
  // the destination: a synced folder uploads whatever lands in it.
  const plain = seal === null ? staging : path.join(dataDir, PLAIN_STAGING_PREFIX + randomUUID());
  try {
    if (seal !== null) await removeLeftoverStaging(dataDir);
    await mkdir(plain);
    await enqueue(async () => {
      await copyDocument(plain);
    });
    for (const folder of [FINANCE_DIR, VOICE_DIR]) {
      await cp(path.join(/* turbopackIgnore: true */ dataDir, folder), path.join(/* turbopackIgnore: true */ plain, folder), { recursive: true }).catch((error) => {
        if (!isMissingFile(error)) throw error;
      });
    }
    if (seal !== null) {
      await mkdir(staging);
      await sealFolder(plain, staging, seal, /** @type {string} */ (key));
      await writeFile(path.join(staging, SEALED_README), SEALED_README_TEXT);
    }
    const target = path.join(destination, folderName);
    await rm(target, { recursive: true, force: true });
    await rename(staging, target);
  } catch (error) {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  } finally {
    if (seal !== null) await rm(plain, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** The folder a sealed backup is put together in, in the data directory, until it is sealed. */
const PLAIN_STAGING_PREFIX = '.backup-staging-';

const SEALED_README = 'README.txt';
const SEALED_README_TEXT = [
  'A PersonalOS backup, sealed (ADR 0109). Every *.sealed file is encrypted',
  'with the key in PERSONALOS_BACKUP_KEY; without that key nothing here opens.',
  '',
  'To open it: get the code (https://github.com/CodeYouness/PersonalOS),',
  'npm ci, then',
  '',
  '  npm run backup:restore -- <this folder> --to <an empty folder>',
  '',
  'and follow docs/development.md, "Restoring by hand".',
  '',
].join('\n');

/**
 * Staging folders a run that was killed left in the data directory.
 *
 * @param {string} dataDir
 * @returns {Promise<void>}
 */
async function removeLeftoverStaging(dataDir) {
  for (const name of await readdir(dataDir)) {
    if (name.startsWith(PLAIN_STAGING_PREFIX)) await rm(path.join(dataDir, name), { recursive: true, force: true });
  }
}

/**
 * Seals every file under `from` into the same place under `to`, named
 * `<file>.sealed`, and opens each one again with the key to compare it with
 * its original: a backup that would not restore fails tonight, not on the
 * day it is needed. Last, the list of those files (`MANIFEST_FILE`).
 *
 * @param {string} from
 * @param {string} to
 * @param {(source: string, target: string) => Promise<void>} seal
 * @param {string} key
 * @returns {Promise<void>}
 */
async function sealFolder(from, to, seal, key) {
  const unseal = createUnsealer(key);
  /** @param {string} relative */
  const walk = async (relative) => {
    for (const entry of await readdir(path.join(from, relative), { withFileTypes: true })) {
      const inner = path.join(relative, entry.name);
      if (entry.isDirectory()) {
        await mkdir(path.join(to, inner));
        await walk(inner);
      } else if (entry.isFile()) {
        listed.push({ path: inner.split(path.sep).join('/'), bytes: (await stat(path.join(from, inner))).size, sha256: await sealChecked(inner) });
      }
    }
  };
  /**
   * @param {string} inner a file under `from`
   * @returns {Promise<string>} the SHA-256 of the original, which the sealed copy opened to
   */
  const sealChecked = async (inner) => {
    const sealed = path.join(to, inner + SEALED_SUFFIX);
    const check = path.join(from, inner + '.check-' + randomUUID());
    await seal(path.join(from, inner), sealed);
    await unseal(sealed, check);
    const [original, opened] = [await fileDigest(path.join(from, inner)), await fileDigest(check)];
    await rm(check, { force: true });
    if (original !== opened) throw new Error('the sealed copy of ' + inner + ' does not open to its original');
    return original;
  };
  /** @type {{ path: string, bytes: number, sha256: string }[]} */
  const listed = [];
  await walk('');
  // The list of what the copy holds, sealed like the rest: a restore reads
  // it to know that nothing is missing.
  await writeFile(path.join(from, MANIFEST_FILE), JSON.stringify({ version: 1, files: listed }, null, 2));
  await sealChecked(MANIFEST_FILE);
}

/**
 * The names of the backup folders in a destination -- only ones the backup
 * made. A destination that does not exist yet has none.
 *
 * @param {string} destination
 * @returns {Promise<string[]>}
 */
export async function listBackupFolders(destination) {
  try {
    const entries = await readdir(destination, { withFileTypes: true });
    return entries.filter((entry) => entry.isDirectory() && parseBackupFolderName(entry.name) !== null).map((entry) => entry.name);
  } catch (error) {
    if (isMissingFile(error)) return [];
    throw error;
  }
}

/**
 * Removes backup folders by name. A name the backup did not make is refused,
 * so nothing else in the destination can be removed through here.
 *
 * @param {string} destination
 * @param {readonly string[]} folderNames
 * @returns {Promise<number>} how many were removed
 */
export async function removeBackupFolders(destination, folderNames) {
  for (const name of folderNames) {
    if (parseBackupFolderName(name) === null) throw new Error('not a backup folder name: ' + JSON.stringify(name));
  }
  for (const name of folderNames) await rm(path.join(destination, name), { recursive: true, force: true });
  return folderNames.length;
}

/**
 * Copies the working document beside itself, named for the label and the
 * run. The label becomes part of a file name, so it is a plain slug.
 *
 * @param {string} label
 * @returns {Promise<string>} where it landed
 */
async function copyAside(label) {
  if (!/^[a-z0-9-]+$/.test(label)) throw new Error('a backup label is lowercase letters, digits and dashes, received ' + JSON.stringify(label));
  const backupPath = workingPath() + '.' + label + '-' + randomUUID() + '.backup';
  await copyFile(workingPath(), backupPath);
  return backupPath;
}

/**
 * What `moveDataTo` moves: every entry of the data directory except the
 * versioned seed, the writer lock and its guards, and an earlier move's
 * marker -- the working document, its backups, the finance folder.
 *
 * @param {string} name
 * @returns {boolean}
 */
function isMovable(name) {
  if (name === SEED_FILE || name === MOVED_FILE || name === '.DS_Store') return false;
  return !name.startsWith('serve.lock');
}

/**
 * Moves the data out of its directory to `destination` (ADR 0085): the
 * plan, or -- with `write` -- the move. Inside the write queue, so no write
 * lands halfway; every file is copied, read back and compared before any
 * original is removed, and a marker left behind names where the data went.
 * Refused when the destination is inside the repository (the working
 * directory), is the data directory itself, or already holds anything, and
 * when there is no working document to move.
 *
 * @param {string} destination an absolute path
 * @param {{ write: boolean }} options
 * @returns {Promise<{ from: string, to: string, entries: string[] }>}
 */
export async function moveDataTo(destination, { write }) {
  return moveDirectoryTo(destination, { write, document: workingPath(), beforeCopy: () => undefined });
}

/**
 * `moveDataTo` for any storage: `document` is the file that must exist to
 * have something to move, `beforeCopy` lets go of it (a database closes its
 * connection) once the queue is held.
 *
 * @param {string} destination
 * @param {{ write: boolean, document: string, beforeCopy: () => void }} options
 * @returns {Promise<{ from: string, to: string, entries: string[] }>}
 */
export async function moveDirectoryTo(destination, { write, document, beforeCopy }) {
  const from = dataDirectory();
  const to = path.resolve(destination);
  // The working directory is the checkout: every command runs from it.
  const repository = path.resolve(/* turbopackIgnore: true */ '.');
  if (to === from) throw new Error('the data is already in ' + to);
  if (to === repository || to.startsWith(repository + path.sep)) {
    throw new Error(to + ' is inside the repository (' + repository + '): the point is to keep the data out of it');
  }
  const existing = await readdir(to).catch((error) => {
    if (isMissingFile(error)) return [];
    throw error;
  });
  if (existing.some((name) => name !== '.DS_Store')) {
    throw new Error(to + ' is not empty: move the data into a new or empty directory');
  }
  return enqueue(async () => {
    try {
      await stat(document);
    } catch (error) {
      if (isMissingFile(error)) throw new Error('there is no ' + path.basename(document) + ' in ' + from + ' to move');
      throw error;
    }
    const entries = (await readdir(from)).filter(isMovable).sort();
    if (!write) return { from, to, entries };
    beforeCopy();

    await mkdir(to, { recursive: true });
    try {
      for (const name of entries) {
        await cp(path.join(from, name), path.join(to, name), { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true });
        await assertSameContents(path.join(from, name), path.join(to, name));
      }
    } catch (error) {
      // Nothing was removed yet: the copies go, the originals stay.
      for (const name of entries) await rm(path.join(to, name), { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
    await writeFile(path.join(from, MOVED_FILE), JSON.stringify({ to, movedAt: new Date().toISOString() }, null, 2) + '\n', 'utf8');
    for (const name of entries) await rm(path.join(from, name), { recursive: true, force: true });
    return { from, to, entries };
  });
}

/**
 * Throws unless `copy` holds exactly what `original` holds, a file byte for
 * byte and a folder entry by entry.
 *
 * @param {string} original
 * @param {string} copy
 * @returns {Promise<void>}
 */
async function assertSameContents(original, copy) {
  const info = await stat(original);
  if (info.isDirectory()) {
    const names = (await readdir(original)).sort();
    const copied = (await readdir(copy)).sort();
    if (names.join('\0') !== copied.join('\0')) throw new Error('the copy of ' + original + ' does not hold the same files');
    for (const name of names) await assertSameContents(path.join(original, name), path.join(copy, name));
    return;
  }
  const [a, b] = await Promise.all([readFile(original), readFile(copy)]);
  if (!a.equals(b)) throw new Error('the copy of ' + original + ' differs from it');
}

/**
 * Throws the working document away so the next read rebuilds it from seed.
 *
 * The document being thrown away might be a real life, not a demo left over
 * from setup, so it is copied aside first -- the same aside-before-rewriting
 * principle the schema migration already applies. The name differs on
 * purpose: migration backs up once per schema version, but reset can run
 * any number of times, so each call gets its own name -- a second reset
 * must never overwrite the only copy of what the first one protected.
 *
 * @returns {Promise<string | null>} where the backup landed, or null when
 *   there was no working document yet to protect.
 */
export async function resetState() {
  return enqueue(async () => {
    const target = workingPath();
    const backupPath = target + '.reset-' + randomUUID() + '.backup';
    let madeBackup = true;

    try {
      await copyFile(target, backupPath);
    } catch (error) {
      if (!isMissingFile(error)) throw error;
      madeBackup = false;
    }

    await writeState(await readSeed());
    return madeBackup ? backupPath : null;
  });
}

/**
 * @param {string} contents
 * @param {string} source
 * @returns {PersonalOsState}
 */
function parse(contents, source) {
  try {
    return JSON.parse(contents);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(source + ' is not valid JSON: ' + reason);
  }
}

/** Every array-shaped collection a current-version document must have. */
const REQUIRED_ARRAY_COLLECTIONS = /** @type {const} */ ([
  'tasks', 'appointments', 'people', 'goals', 'links', 'captures', 'memory', 'journal',
  'events', 'reviews', 'actions', 'accounts', 'observations', 'trades', 'prices', 'transactions', 'snapshots', 'syncStates', 'runs',
  'experiments', 'commitments', 'insights', 'wellbeing', 'voiceNotes', 'readingSessions',
]);

/** Every object-shaped section a current-version document must have. */
const REQUIRED_OBJECT_SECTIONS = /** @type {const} */ (['profile', 'dailyLogs']);

/**
 * Shape, not contents: does this look like a personalos document at all, not
 * whether the tasks inside it are individually well formed. A document
 * missing a piece entirely -- truncated, hand-edited, from the wrong app --
 * fails here, naming the file and the missing part, rather than reaching a
 * card as `undefined` and failing there with no way back to the cause.
 *
 * Only meaningful against a document already at CURRENT_SCHEMA_VERSION:
 * migrate() is what turns an older shape into this one, so this runs after
 * migration, never before.
 *
 * @param {any} state
 * @param {string} source
 * @returns {void}
 */
export function assertShape(state, source) {
  if (typeof state !== 'object' || state === null || Array.isArray(state)) {
    throw new Error(source + ' is not a personalos document: expected an object at the top level');
  }
  for (const key of REQUIRED_ARRAY_COLLECTIONS) {
    if (!Array.isArray(state[key])) {
      throw new Error(source + ' is missing its "' + key + '" collection (expected an array)');
    }
  }
  for (const key of REQUIRED_OBJECT_SECTIONS) {
    const value = state[key];
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new Error(source + ' is missing its "' + key + '" section (expected an object)');
    }
  }
}

/**
 * @param {unknown} error
 * @returns {boolean}
 */
export function isMissingFile(error) {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    /** @type {{ code?: unknown }} */ (error).code === 'ENOENT'
  );
}
