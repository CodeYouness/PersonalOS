/**
 * /api/commitments -- making, correcting, dropping and deleting an if-then
 * commitment from the Goals panel (ADR 0090): the real routes against a
 * sandboxed store.
 */

import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

/** @type {string} */
let sandbox;
/** @type {typeof import('@/app/api/commitments/route.js')} */
let listRoute;
/** @type {typeof import('@/app/api/commitments/[id]/route.js')} */
let route;
/** @type {typeof import('@/app/api/commitments/[id]/drop/route.js')} */
let dropRoute;
/** @type {typeof import('@/lib/store.js')} */
let store;

beforeAll(async () => {
  sandbox = await mkdtemp(path.join(tmpdir(), 'personalos-commitments-'));
  await cp('data/seed.json', path.join(sandbox, 'seed.json'));
  process.env.DATA_DIR = sandbox;
  listRoute = await import('@/app/api/commitments/route.js');
  route = await import('@/app/api/commitments/[id]/route.js');
  dropRoute = await import('@/app/api/commitments/[id]/drop/route.js');
  store = await import('@/lib/store.js');
});

afterAll(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

beforeEach(async () => {
  await store.resetToSeed();
});

/** @param {string} method @param {unknown} body */
const json = (method, body) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
/** @param {string} id */
const params = (id) => ({ params: Promise.resolve({ id }) });

/** @param {unknown} body */
const make = (body) => listRoute.POST(new Request('http://localhost/api/commitments', json('POST', body)));

describe('/api/commitments', () => {
  it('makes one on a goal, and reads it back with its goal', async () => {
    const goal = await store.createGoal({ name: 'Run 10k', horizon: 'month' });
    const response = await make({ goalId: goal.id, when: 'I skip a run', action: 'I run Sunday' });
    expect(response.status).toBe(200);
    const { commitment } = await response.json();
    expect(await store.getCommitmentsWithGoals()).toEqual([{ commitment, goalId: goal.id }]);
  });

  it('answers 400 with the store\'s words', async () => {
    const response = await make({ goalId: 'goal_missing', when: 'a', action: 'b' });
    expect(response.status).toBe(400);
    expect((await response.json()).message).toMatch(/no goal/);
  });

  it('corrects, drops once, and deletes; 404 for an unknown one', async () => {
    const goal = await store.createGoal({ name: 'Run 10k', horizon: 'month' });
    const { commitment } = await (await make({ goalId: goal.id, when: 'I skip a run', action: 'I run Sunday' })).json();

    const fixed = await route.PATCH(new Request('http://localhost/', json('PATCH', { action: 'I run Monday' })), params(commitment.id));
    expect(fixed.status).toBe(200);
    expect((await store.getCommitment(commitment.id))?.action).toBe('I run Monday');
    expect((await route.PATCH(new Request('http://localhost/', json('PATCH', {})), params(commitment.id))).status).toBe(400);

    const drop = () => dropRoute.POST(new Request('http://localhost/', { method: 'POST' }), params(commitment.id));
    expect((await drop()).status).toBe(200);
    expect((await drop()).status).toBe(400);

    expect((await route.DELETE(new Request('http://localhost/', { method: 'DELETE' }), params(commitment.id))).status).toBe(200);
    expect(await store.getCommitment(commitment.id)).toBeNull();
    expect((await route.DELETE(new Request('http://localhost/', { method: 'DELETE' }), params(commitment.id))).status).toBe(404);
    expect((await dropRoute.POST(new Request('http://localhost/', { method: 'POST' }), params('commitment_none'))).status).toBe(404);
  });
});
