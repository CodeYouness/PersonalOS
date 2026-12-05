/**
 * `npm run data:move` (ADR 0085): the data leaves the repository whole, or
 * not at all, and the directory it left refuses to start again from the seed.
 */

import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/** @type {string} */
let root;
/** @type {string} */
let dataDir;
/** @type {typeof import('@/lib/adapters/json/file.js')} */
let file;

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'personalos-move-'));
  dataDir = path.join(root, 'data');
  await mkdir(path.join(dataDir, 'finance'), { recursive: true });
  process.env.DATA_DIR = dataDir;
  file = await import('@/lib/adapters/json/file.js');
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('the seed', () => {
  it("is the repository's when the data directory has none", async () => {
    expect(file.seedPath()).toBe(path.resolve('data/seed.json'));
    const state = await file.readState();
    expect(state.profile.name).toBeTruthy();
  });
});

describe('moveDataTo', () => {
  it('refuses a destination inside the repository', async () => {
    await expect(file.moveDataTo(path.resolve('somewhere'), { write: false })).rejects.toThrow(/inside the repository/);
  });

  it('refuses a destination that already holds something', async () => {
    const busy = path.join(root, 'busy');
    await mkdir(busy);
    await writeFile(path.join(busy, 'notes.txt'), 'mine');
    await expect(file.moveDataTo(busy, { write: false })).rejects.toThrow(/not empty/);
  });

  it('plans without touching anything on a dry run', async () => {
    await writeFile(path.join(dataDir, 'finance', 'card.json'), '{"rows":[]}');
    const plan = await file.moveDataTo(path.join(root, 'elsewhere'), { write: false });
    expect(plan.entries).toEqual(['finance', 'personalos.json']);
    expect(await readdir(dataDir)).toContain('personalos.json');
    await expect(readdir(path.join(root, 'elsewhere'))).rejects.toThrow();
  });

  it('moves every file, leaves a marker, and the old directory refuses a fresh start', async () => {
    await file.updateState((state) => {
      state.profile.focus = 'Not the seed';
    });
    const to = path.join(root, 'elsewhere');
    const before = await readFile(path.join(dataDir, 'personalos.json'), 'utf8');

    const moved = await file.moveDataTo(to, { write: true });

    expect(moved.entries).toEqual(['finance', 'personalos.json']);
    expect(await readFile(path.join(to, 'personalos.json'), 'utf8')).toBe(before);
    expect(await readFile(path.join(to, 'finance', 'card.json'), 'utf8')).toBe('{"rows":[]}');
    expect((await readdir(dataDir)).sort()).toEqual(['moved.json']);
    await expect(file.readState()).rejects.toThrow('was moved to ' + to);
  });
});
