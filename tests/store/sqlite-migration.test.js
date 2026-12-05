/**
 * SQLite storage (ADR 0086) migrates an older document as the JSON file
 * does: a copy aside first, then the document at the current version.
 */

import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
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
