/**
 * POST /api/reading/import (ADR 0110): Almanac's sessions file, its columns
 * as its settings download them, imported once however often it is given and
 * refused whole when a line cannot be read. The books are made up.
 */

import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

/** @type {string} */
let sandbox;
/** @type {typeof import('@/app/api/reading/import/route.js')} */
let route;
/** @type {typeof import('@/lib/store.js')} */
let store;

beforeAll(async () => {
  sandbox = await mkdtemp(path.join(tmpdir(), 'personalos-reading-import-'));
  await cp('data/seed.json', path.join(sandbox, 'seed.json'));
  process.env.DATA_DIR = sandbox;
  route = await import('@/app/api/reading/import/route.js');
  store = await import('@/lib/store.js');
});

afterAll(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

beforeEach(async () => {
  await store.resetToSeed();
});

const HEADER = 'started_at,date,time,duration_min,title,author,from_percent,to_percent,file,duration_s,document';
const FIRST = '2026-12-11T19:13:53Z,2026-12-11,20:13,54.5,A Book,An Author,1.79,15.8,/BOOKS/A Book.epub,3268,aaa';
const QUOTED = '2026-12-18T23:09:57Z,2026-12-19,00:09,2.6,"One, two",Someone,32.05,34.69,"/BOOKS/One, two.epub",157,bbb';
const EMPTY = '2026-12-20T10:00:00Z,2026-12-20,11:00,0,A Book,An Author,15.8,15.8,/BOOKS/A Book.epub,0,aaa';

/** @param {string[]} lines */
const post = (...lines) => route.POST(new Request('http://localhost/', { method: 'POST', body: lines.join('\n') + '\n' }));

describe('POST /api/reading/import', () => {
  it('imports the sessions, leaving out one of no length', async () => {
    const response = await post(HEADER, FIRST, QUOTED, EMPTY);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, created: 2, updated: 0, unchanged: 0, skipped: 1 });
    expect((await store.getReadingSessions()).map(({ book, seconds }) => [book, seconds])).toEqual([['A Book', 3268], ['One, two', 157]]);
  });

  it('changes nothing when the same file is given again', async () => {
    await post(HEADER, FIRST, QUOTED);
    expect(await (await post(HEADER, FIRST, QUOTED)).json()).toMatchObject({ created: 0, updated: 0, unchanged: 2 });
  });

  it('refuses another file, naming what it lacks', async () => {
    const response = await post('date,amount', '2026-12-11,10');
    expect(response.status).toBe(400);
    expect((await response.json()).message).toContain('started_at');
  });

  it.each([
    ['an instant with no zone', FIRST.replace('53Z', '53')],
    ['a duration that is not a number', FIRST.replace('3268', 'long')],
    ['a duration longer than a day', FIRST.replace('3268', '90000')],
  ])('writes nothing at all with %s on one line', async (_what, bad) => {
    expect((await post(HEADER, QUOTED, bad)).status).toBe(400);
    expect(await store.getReadingSessions()).toEqual([]);
  });
});
