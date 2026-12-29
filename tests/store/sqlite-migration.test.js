/**
 * SQLite storage (ADR 0086) migrates an older document as the JSON file
 * does: a copy aside first, then the document at the current version.
 */

import { copyFile, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, expect, it } from 'vitest';

import { CURRENT_SCHEMA_VERSION } from '@/lib/adapters/json/migrations.js';

/** @type {string} */
let dataDir;
/** @type {typeof import('@/lib/adapters/sqlite/database.js')} */
let sqlite;

beforeAll(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), 'personalos-sqlite-migrate-'));
  process.env.DATA_DIR = dataDir;
  process.env.PERSONALOS_STORAGE = 'sqlite';
  sqlite = await import('@/lib/adapters/sqlite/database.js');
});

afterAll(async () => {
  sqlite.closeDatabase();
  await rm(dataDir, { recursive: true, force: true });
});

it('backs the database up, then migrates a document one version behind', async () => {
  const seed = JSON.parse(await readFile('data/seed.json', 'utf8'));
  await sqlite.writeFreshState({ ...seed, schemaVersion: CURRENT_SCHEMA_VERSION - 1 });

  const state = await sqlite.readState();

  expect(state.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  expect(await readdir(dataDir)).toContain('personalos.sqlite.v' + (CURRENT_SCHEMA_VERSION - 1) + '.backup');
});

it('migrates again from the same version, as after a restore, and keeps both copies', async () => {
  // The restore: the copy the first migration kept is put back as the database.
  const version = CURRENT_SCHEMA_VERSION - 1;
  sqlite.closeDatabase();
  for (const suffix of ['-wal', '-shm']) await rm(sqlite.workingPath() + suffix, { force: true });
  await copyFile(sqlite.workingPath() + '.v' + version + '.backup', sqlite.workingPath());

  const state = await sqlite.readState();

  expect(state.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  const copies = (await readdir(dataDir)).filter((name) => name.startsWith('personalos.sqlite.v' + version) && name.endsWith('.backup'));
  expect(copies).toHaveLength(2);
});

it('starts from the seed when the database is new, and rolls back a refused change', async () => {
  await sqlite.resetState();
  const before = await sqlite.readState();
  await expect(
    sqlite.updateState((state) => {
      state.profile.focus = 'half a change';
      throw new Error('refused');
    })
  ).rejects.toThrow('refused');
  expect(await sqlite.readState()).toStrictEqual(before);
});

it('builds the search index for a database written before it existed', async () => {
  await sqlite.resetState();
  await sqlite.updateState((state) => {
    state.journal.push(/** @type {any} */ ({ id: 'journal_old', date: '2026-01-01', text: 'Ippopotamo al lago', tags: [] }));
  });
  const { DatabaseSync } = await import('node:sqlite');
  sqlite.closeDatabase();
  const raw = new DatabaseSync(sqlite.workingPath());
  raw.exec("DELETE FROM search_index; DELETE FROM meta WHERE key = 'searchIndex';");
  raw.close();

  expect(await sqlite.searchIds(['ippopot'])).toEqual([{ kind: 'journal', id: 'journal_old' }]);
});
