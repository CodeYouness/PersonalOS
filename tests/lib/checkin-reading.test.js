/**
 * The e-reader's minutes in the check-in (ADR 0105): imported once however
 * often the file is, counted on the day they started in the user's timezone,
 * and answering no question. Run against the seed in a throwaway DATA_DIR.
 */

import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const DAY = '2026-09-24';

/** @type {string} */
let sandbox;
/** @type {typeof import('@/lib/checkin/day.js')} */
let checkin;
/** @type {typeof import('@/lib/store.js')} */
let store;

beforeAll(async () => {
  sandbox = await mkdtemp(path.join(tmpdir(), 'personalos-checkin-reading-'));
  await cp('data/seed.json', path.join(sandbox, 'seed.json'));
  process.env.DATA_DIR = sandbox;
  process.env.USER_TIMEZONE = 'Europe/Rome';
  checkin = await import('@/lib/checkin/day.js');
  store = await import('@/lib/store.js');
});

afterAll(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

beforeEach(async () => {
  await store.resetToSeed();
});

/** @param {string} startedAt @param {number} seconds @param {object} [over] */
function session(startedAt, seconds, over = {}) {
  return { startedAt, seconds, book: 'A book.epub', origin: { source: 'almanac', externalId: startedAt, syncedAt: startedAt, sourceUpdatedAt: null }, ...over };
}

describe('the e-reader minutes in the check-in', () => {
  it('adds the day\'s sessions, by the day they started in the user\'s timezone', async () => {
    await store.upsertReadingSessionsByOrigin([
      session('2026-09-23T22:30:00Z', 610), // half past midnight on the 24th in Rome
      session('2026-09-24T19:00:00Z', 890),
      session('2026-09-24T22:30:00Z', 3000), // the 25th
    ]);
    expect((await checkin.checkinDay(DAY, DAY)).readingMinutes).toBe(25);
  });

  it('says nothing for a day with no session: unknown, not zero', async () => {
    expect((await checkin.checkinDay(DAY, DAY)).readingMinutes).toBeNull();
  });

  it('answers no question and writes no habit', async () => {
    const before = await checkin.checkinDay(DAY, DAY);
    await store.upsertReadingSessionsByOrigin([session('2026-09-24T19:00:00Z', 3600)]);
    const after = await checkin.checkinDay(DAY, DAY);
    expect(after.questions).toEqual(before.questions);
    expect(after.answers).toEqual(before.answers);
  });

  it('imports the same sessions once, and updates one the source changed', async () => {
    const first = [session('2026-09-24T19:00:00Z', 600), session('2026-09-24T20:00:00Z', 600)];
    expect(await store.upsertReadingSessionsByOrigin(first)).toEqual({ created: 2, updated: 0, unchanged: 0 });
    expect(await store.upsertReadingSessionsByOrigin([first[0], { ...first[1], seconds: 900 }])).toEqual({ created: 0, updated: 1, unchanged: 1 });
    expect(await store.getReadingSessions()).toHaveLength(2);
  });

  it('refuses the whole import when one session is bad', async () => {
    await expect(store.upsertReadingSessionsByOrigin([session('2026-09-24T19:00:00Z', 600), session('2026-09-24T20:00:00Z', 1.5)])).rejects.toThrow('seconds');
    await expect(store.upsertReadingSessionsByOrigin([session('not a day', 600)])).rejects.toThrow('startedAt');
    expect(await store.getReadingSessions()).toEqual([]);
  });
});
