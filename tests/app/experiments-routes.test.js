/**
 * /api/experiments -- declaring, correcting, closing and deleting an
 * experiment from the Review screen (ADR 0089): the real routes against a
 * sandboxed store, every assertion read back through the store.
 */

import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

/** @type {string} */
let sandbox;
/** @type {typeof import('@/app/api/experiments/route.js')} */
let listRoute;
/** @type {typeof import('@/app/api/experiments/[id]/route.js')} */
let route;
/** @type {typeof import('@/app/api/experiments/[id]/close/route.js')} */
let closeRoute;
/** @type {typeof import('@/lib/store.js')} */
let store;
/** @type {typeof import('@/lib/domain/dates.js')} */
let dates;

beforeAll(async () => {
  sandbox = await mkdtemp(path.join(tmpdir(), 'personalos-experiments-'));
  await cp('data/seed.json', path.join(sandbox, 'seed.json'));
  process.env.DATA_DIR = sandbox;
  listRoute = await import('@/app/api/experiments/route.js');
  route = await import('@/app/api/experiments/[id]/route.js');
  closeRoute = await import('@/app/api/experiments/[id]/close/route.js');
  store = await import('@/lib/store.js');
  dates = await import('@/lib/domain/dates.js');
});

afterAll(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

beforeEach(async () => {
  await store.resetToSeed();
});

/** @param {string} method @param {unknown} body */
function json(method, body) {
  return {
    method,
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  };
}

/** @param {unknown} body */
const declare = (body) => listRoute.POST(new Request('http://localhost/api/experiments', json('POST', body)));
/** @param {string} id */
const params = (id) => ({ params: Promise.resolve({ id }) });

/** Two weeks from today. */
const twoWeeks = () => ({
  change: 'Phone out of the bedroom',
  measure: 'Energy',
  from: dates.today(),
  to: dates.shiftDayKey(dates.today(), 13),
});

describe('POST /api/experiments', () => {
  it('declares an experiment', async () => {
    const response = await declare(twoWeeks());
    expect(response.status).toBe(200);
    const { experiment } = await response.json();
    expect(await store.getExperiment(experiment.id)).toMatchObject({ change: 'Phone out of the bedroom', closedOn: null });
  });

  it('answers 400 with the store\'s words, and writes nothing', async () => {
    const response = await declare({ ...twoWeeks(), from: dates.shiftDayKey(dates.today(), -2) });
    expect(response.status).toBe(400);
    expect((await response.json()).message).toMatch(/starts today or later/);
    expect(await store.getExperiments()).toEqual([]);
    expect((await declare('not json')).status).toBe(400);
  });
});

describe('/api/experiments/[id]', () => {
  it('reads, corrects and deletes one', async () => {
    const { experiment } = await (await declare(twoWeeks())).json();
    const read = await route.GET(new Request('http://localhost/'), params(experiment.id));
    expect((await read.json()).experiment.id).toBe(experiment.id);

    const fixed = await route.PATCH(new Request('http://localhost/', json('PATCH', { measure: 'Mood' })), params(experiment.id));
    expect(fixed.status).toBe(200);
    expect((await store.getExperiment(experiment.id))?.measure).toBe('Mood');

    const deleted = await route.DELETE(new Request('http://localhost/', { method: 'DELETE' }), params(experiment.id));
    expect(deleted.status).toBe(200);
    expect(await store.getExperiment(experiment.id)).toBeNull();
  });

  it('answers 404 for an unknown one and 400 for an empty or refused patch', async () => {
    const missing = await route.PATCH(new Request('http://localhost/', json('PATCH', { measure: 'x' })), params('experiment_none'));
    expect(missing.status).toBe(404);
    expect((await route.GET(new Request('http://localhost/'), params('experiment_none'))).status).toBe(404);
    expect((await route.DELETE(new Request('http://localhost/', { method: 'DELETE' }), params('experiment_none'))).status).toBe(404);

    const { experiment } = await (await declare(twoWeeks())).json();
    expect((await route.PATCH(new Request('http://localhost/', json('PATCH', {})), params(experiment.id))).status).toBe(400);
    expect((await route.PATCH(new Request('http://localhost/', json('PATCH', { verdict: 'keep' })), params(experiment.id))).status).toBe(400);
  });
});

describe('POST /api/experiments/[id]/close', () => {
  it('closes one with a verdict, once', async () => {
    const { experiment } = await (await declare(twoWeeks())).json();
    const close = () => closeRoute.POST(new Request('http://localhost/', json('POST', { verdict: 'keep', note: 'Slept better' })), params(experiment.id));

    expect((await close()).status).toBe(200);
    expect(await store.getExperiment(experiment.id)).toMatchObject({ verdict: 'keep', closedOn: dates.today() });
    const again = await close();
    expect(again.status).toBe(400);
    expect((await again.json()).message).toMatch(/closed on/);
  });

  it('answers 404 for an unknown one', async () => {
    const response = await closeRoute.POST(new Request('http://localhost/', json('POST', { verdict: 'keep' })), params('experiment_none'));
    expect(response.status).toBe(404);
  });
});
