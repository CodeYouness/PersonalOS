/**
 * `npm run data:convert-storage` (ADR 0086): the data crosses from the JSON
 * file to SQLite and back whole, and the storage it left refuses a fresh
 * start from the seed.
 */

import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/** @type {string} */
let dataDir;
/** @type {typeof import('@/lib/adapters/json/backend.js')} */
let backend;
/** @type {typeof import('@/lib/adapters/json/file.js')} */
let file;
/** @type {typeof import('@/lib/adapters/sqlite/database.js')} */
let sqlite;

beforeAll(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), 'personalos-convert-'));
  process.env.DATA_DIR = dataDir;
  delete process.env.PERSONALOS_STORAGE;
  backend = await import('@/lib/adapters/json/backend.js');
  file = await import('@/lib/adapters/json/file.js');
  sqlite = await import('@/lib/adapters/sqlite/database.js');
});

afterAll(async () => {
  sqlite.closeDatabase();
  await rm(dataDir, { recursive: true, force: true });
});

describe('convertStorage', () => {
  it('refuses when there is nothing to convert', async () => {
    await expect(backend.convertStorage('sqlite', { write: false })).rejects.toThrow(/no .*personalos.json to convert/);
  });

  it('moves the document to SQLite whole, puts the file aside and stops the JSON storage', async () => {
    await file.updateState((state) => {
      state.profile.focus = 'Not the seed';
      state.dailyLogs['2026-12-01'] = /** @type {any} */ ({ habits: {} });
    });
    const before = await file.readState();

    const dry = await backend.convertStorage('sqlite', { write: false });
    expect(dry.asidePath).toBeNull();
    expect(await sqlite.hasDocument()).toBe(false);

    const done = await backend.convertStorage('sqlite', { write: true });

    expect(done.asidePath).toMatch(/personalos\.json\.converted-.*\.backup$/);
    expect(await sqlite.readState()).toStrictEqual(before);
    expect(await readdir(dataDir)).toContain('converted.json');
    await expect(file.readState()).rejects.toThrow('PERSONALOS_STORAGE=sqlite');
  });

  it('keeps changes made in SQLite one row at a time, and converts back', async () => {
    await sqlite.updateState((state) => {
      state.tasks.splice(0, 1);
      state.profile.focus = 'Changed in SQLite';
    });
    const before = await sqlite.readState();
    expect(before.profile.focus).toBe('Changed in SQLite');

    await backend.convertStorage('json', { write: true });

    expect(await file.readState()).toStrictEqual(before);
    await expect(sqlite.readState()).rejects.toThrow('PERSONALOS_STORAGE=json');
  });
});
