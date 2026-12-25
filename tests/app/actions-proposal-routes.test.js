/**
 * POST /api/actions/[id]/accept and /discard (ADR 0080): a proposal waiting
 * is made or set aside; anything else is refused with its reason. Tested on
 * a `task.create` proposed through the registry, against the seed.
 */

import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/** @type {string} */
let sandbox;
/** @type {typeof import('@/app/api/actions/[id]/accept/route.js')} */
let acceptRoute;
/** @type {typeof import('@/app/api/actions/[id]/discard/route.js')} */
let discardRoute;
/** @type {typeof import('@/lib/actions/registry.js')} */
let registry;
/** @type {typeof import('@/lib/store.js')} */
let store;

const DAY = '2026-04-02';

beforeAll(async () => {
  sandbox = await mkdtemp(path.join(tmpdir(), 'personalos-actions-proposal-'));
  await cp('data/seed.json', path.join(sandbox, 'seed.json'));
  process.env.DATA_DIR = sandbox;
  acceptRoute = await import('@/app/api/actions/[id]/accept/route.js');
  discardRoute = await import('@/app/api/actions/[id]/discard/route.js');
  registry = await import('@/lib/actions/registry.js');
  store = await import('@/lib/store.js');
});

afterAll(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

beforeEach(async () => {
  await store.resetToSeed();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

/**
 * @param {typeof acceptRoute} route
 * @param {string} id
 * @param {string} [body]
 */
async function call(route, id, body) {
  const response = await route.POST(new Request('http://localhost/api/actions/' + id, { method: 'POST', body }), { params: Promise.resolve({ id }) });
  return { status: response.status, body: await response.json() };
}

async function proposeTask() {
  const { lines } = await registry.proposeActions([{ name: 'task.create', params: { title: 'Renew the library card' } }], {
    day: DAY,
    source: 'checkin',
    origin: { type: 'checkin', id: null },
  });
  expect(lines[0]).toMatchObject({ status: 'proposed', undoable: false });
  return /** @type {string} */ (lines[0].actionId);
}

const tasksTitled = async () => (await store.getTasks()).filter((task) => task.title === 'Renew the library card');

describe('accepting a proposal', () => {
  it('makes it, once, and its line becomes one that can be undone', async () => {
    const id = await proposeTask();
    expect(await tasksTitled()).toEqual([]);

    expect(await call(acceptRoute, id)).toEqual({ status: 200, body: { ok: true } });
    expect(await tasksTitled()).toHaveLength(1);
    expect((await registry.receiptFor({ day: DAY })).lines).toEqual([expect.objectContaining({ status: 'done', undoable: true })]);

    expect(await call(acceptRoute, id)).toMatchObject({ status: 400, body: { reason: 'not-proposed' } });
    expect(await tasksTitled()).toHaveLength(1);
  });

  it('files money on the account picked, and refuses a body that is not one', async () => {
    await registry.proposeActions([{ name: 'expense.record', params: { amount: 1000 } }], { day: DAY, source: 'checkin', origin: { type: 'checkin', id: null } });
    const [{ id }] = await registry.pendingProposals();
    expect(await call(acceptRoute, id)).toMatchObject({ status: 400, body: { reason: 'refused', message: store.NO_ACCOUNT_TO_FILE_ON } });
    for (const bad of ['not json', '[]', 'null', '{"accountId":3}', '{"amount":1}']) expect(await call(acceptRoute, id, bad)).toMatchObject({ status: 400 });
    expect(await call(acceptRoute, id, JSON.stringify({ accountId: 'account_seed_current' }))).toEqual({ status: 200, body: { ok: true } });
  });

  it('answers 404 for no such action', async () => {
    expect(await call(acceptRoute, 'action_missing')).toMatchObject({ status: 404, body: { reason: 'not-found' } });
  });
});

describe('discarding a proposal', () => {
  it('writes nothing and cannot be accepted after', async () => {
    const id = await proposeTask();
    expect(await call(discardRoute, id)).toEqual({ status: 200, body: { ok: true } });
    expect(await call(acceptRoute, id)).toMatchObject({ status: 400, body: { reason: 'not-proposed' } });
    expect(await tasksTitled()).toEqual([]);
    expect(await registry.pendingProposals()).toEqual([]);
  });

  it('refuses a line already made', async () => {
    const { lines } = await registry.runActions([{ name: 'task.create', params: { title: 'Renew the library card' } }], {
      day: DAY,
      source: 'checkin',
      origin: { type: 'checkin', id: null },
    });
    expect(await call(discardRoute, /** @type {string} */ (lines[0].actionId))).toMatchObject({ status: 400, body: { reason: 'not-proposed' } });
  });
});
