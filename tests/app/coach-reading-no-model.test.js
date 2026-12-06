/**
 * The weekly reading with no model (ADR 0091): `no-model`, as a 200, and no
 * run recorded -- nothing ran. And keeping, discarding and forgetting an item
 * through /api/insights.
 */

import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

/** @type {string} */
let sandbox;
/** @type {typeof import('@/app/api/coach/reading/route.js')} */
let route;
/** @type {typeof import('@/app/api/insights/route.js')} */
let insightsRoute;
/** @type {typeof import('@/app/api/insights/[id]/route.js')} */
let insightRoute;
/** @type {typeof import('@/lib/store.js')} */
let store;
/** @type {typeof import('@/lib/domain/dates.js')} */
let dates;

beforeAll(async () => {
  sandbox = await mkdtemp(path.join(tmpdir(), 'personalos-coach-no-model-'));
  await cp('data/seed.json', path.join(sandbox, 'seed.json'));
  process.env.DATA_DIR = sandbox;
  delete process.env.ANTHROPIC_API_KEY;
  route = await import('@/app/api/coach/reading/route.js');
  insightsRoute = await import('@/app/api/insights/route.js');
  insightRoute = await import('@/app/api/insights/[id]/route.js');
  store = await import('@/lib/store.js');
  dates = await import('@/lib/domain/dates.js');
});

afterAll(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

beforeEach(async () => {
  await store.resetToSeed();
});

const monday = () => dates.weekDayKeys(dates.today())[0];

/** @param {unknown} body */
const save = (body) =>
  insightsRoute.POST(new Request('http://localhost/api/insights', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));

describe('POST /api/coach/reading with no model', () => {
  it('answers no-model and records no run', async () => {
    const response = await route.POST(
      new Request('http://localhost/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ week: monday() }) })
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ outcome: 'no-model' });
    expect(await store.getRuns({ schedule: 'weekly-reading' })).toEqual([]);
  });
});

describe('/api/insights', () => {
  it('keeps an item, then forgets it', async () => {
    const response = await save({ week: monday(), kind: 'observation', text: 'Una settimana regolare.', cites: ['figure:mood-avg:week'], status: 'kept' });
    expect(response.status).toBe(200);
    const { insight } = await response.json();
    expect(await store.getInsights({ week: monday() })).toEqual([insight]);

    const forgotten = await insightRoute.DELETE(new Request('http://localhost/', { method: 'DELETE' }), { params: Promise.resolve({ id: insight.id }) });
    expect(forgotten.status).toBe(200);
    expect(await store.getInsights()).toEqual([]);
    expect((await insightRoute.DELETE(new Request('http://localhost/', { method: 'DELETE' }), { params: Promise.resolve({ id: insight.id }) })).status).toBe(404);
  });

  it('answers 400 with the store\'s words', async () => {
    const response = await save({ week: monday(), kind: 'observation', text: 'x', cites: [], status: 'kept' });
    expect(response.status).toBe(400);
    expect((await response.json()).message).toMatch(/cites/);
  });
});
