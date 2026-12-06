/**
 * /api/wellbeing/[month] (ADR 0092): a month's WHO-5 answered, corrected and
 * deleted, against a sandboxed store.
 */

import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

/** @type {string} */
let sandbox;
/** @type {typeof import('@/app/api/wellbeing/[month]/route.js')} */
let route;
/** @type {typeof import('@/lib/store.js')} */
let store;

beforeAll(async () => {
  sandbox = await mkdtemp(path.join(tmpdir(), 'personalos-wellbeing-'));
  await cp('data/seed.json', path.join(sandbox, 'seed.json'));
  process.env.DATA_DIR = sandbox;
  route = await import('@/app/api/wellbeing/[month]/route.js');
  store = await import('@/lib/store.js');
});

afterAll(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

beforeEach(async () => {
  await store.resetToSeed();
});

/** @param {string} month */
const params = (month) => ({ params: Promise.resolve({ month }) });
/** @param {string} month @param {unknown} body */
const put = (month, body) =>
  route.PUT(new Request('http://localhost/', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), params(month));

describe('/api/wellbeing/[month]', () => {
  it('saves a month, corrects it, and deletes it', async () => {
    expect((await put('2026-10', { answers: [3, 3, 3, 3, 3] })).status).toBe(200);
    expect((await put('2026-10', { answers: [4, 4, 4, 4, 4] })).status).toBe(200);
    expect((await store.getWellbeingChecks()).map((check) => check.answers)).toEqual([[4, 4, 4, 4, 4]]);
    expect((await route.DELETE(new Request('http://localhost/', { method: 'DELETE' }), params('2026-10'))).status).toBe(200);
    expect((await route.DELETE(new Request('http://localhost/', { method: 'DELETE' }), params('2026-10'))).status).toBe(404);
  });

  it('answers 400 with the store\'s words', async () => {
    const response = await put('2026-10', { answers: [3, 3] });
    expect(response.status).toBe(400);
    expect((await response.json()).message).toMatch(/5 whole numbers/);
  });
});
