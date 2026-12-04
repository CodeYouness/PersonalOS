/**
 * The capture route and Refile with a model: the SDK is mocked and a key is
 * set before anything is imported, since the environment is read once at
 * import. Kept apart from capture-route.test.js, whose every test relies on
 * there being no model at all.
 */

import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mockCreate = vi.fn();

vi.mock('@anthropic-ai/sdk', () => ({
  default: vi.fn().mockImplementation(function MockAnthropic() {
    return { messages: { create: mockCreate } };
  }),
}));

/** Thursday 24 September 2026, noon in Rome. */
const NOON = new Date('2026-09-24T10:00:00Z');

/** @type {string} */
let sandbox;
/** @type {typeof import('@/app/api/capture/route.js')} */
let route;
/** @type {typeof import('@/app/api/captures/[id]/route.js')} */
let captureIdRoute;
/** @type {typeof import('@/lib/store.js')} */
let store;
/** @type {typeof import('@/lib/actions/registry.js')} */
let registry;

beforeAll(async () => {
  sandbox = await mkdtemp(path.join(tmpdir(), 'personalos-capture-model-'));
  await cp('data/seed.json', path.join(sandbox, 'seed.json'));
  process.env.DATA_DIR = sandbox;
  process.env.ANTHROPIC_API_KEY = 'test-key';
  // Three different models, so a call wired to the wrong one fails (ADR 0030).
  process.env.ANTHROPIC_MODEL_CLASSIFY = 'claude-test-classify';
  process.env.ANTHROPIC_MODEL_EXTRACT = 'claude-test-extract';
  process.env.ANTHROPIC_MODEL_ANSWER = 'claude-test-answer';
  route = await import('@/app/api/capture/route.js');
  captureIdRoute = await import('@/app/api/captures/[id]/route.js');
  store = await import('@/lib/store.js');
  registry = await import('@/lib/actions/registry.js');
});

afterAll(async () => {
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_MODEL_CLASSIFY;
  delete process.env.ANTHROPIC_MODEL_EXTRACT;
  delete process.env.ANTHROPIC_MODEL_ANSWER;
  await rm(sandbox, { recursive: true, force: true });
});

beforeEach(async () => {
  await store.resetToSeed();
  mockCreate.mockReset();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOON);
});

afterEach(() => {
  vi.useRealTimers();
});

/** @param {Record<string, unknown>} input what the model answers */
function modelSays(input) {
  mockCreate.mockResolvedValueOnce({ content: [{ type: 'tool_use', input }] });
}

/** @param {string} text */
async function post(text) {
  const response = await route.POST(
    new Request('http://localhost/api/capture', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text }),
    })
  );
  return response.json();
}

describe('POST /api/capture with a model', () => {
  it('files on the classify model, not the one for extraction or answers', async () => {
    modelSays({ destination: 'task', title: 'Call the plumber' });

    await post('call the plumber');

    expect(mockCreate.mock.calls[0][0].model).toBe('claude-test-classify');
  });

  it('files a weight the model read on yesterday, with no time', async () => {
    modelSays({ destination: 'health', weight: 74.2, date: '2026-09-23' });

    const body = await post('mi sono pesato ieri, settantaquattro e due');

    expect(body).toMatchObject({ destination: 'health', route: 'model' });
    expect((await store.getDailyLog('2026-09-23')).measurements).toEqual([
      expect.objectContaining({ id: body.recordId, metric: 'weight', value: 74.2, recordedAt: null }),
    ]);
  });

  it('files a weight today at the moment it was said when the model places it nowhere else', async () => {
    modelSays({ destination: 'health', weight: 74.6 });

    const body = await post('settantaquattro e sei stamattina');

    expect(await store.getMeasurement(body.recordId)).toMatchObject({ value: 74.6, recordedAt: NOON.toISOString() });
    expect((await store.getDailyLog('2026-09-24')).measurements.map((m) => m.id)).toContain(body.recordId);
  });

  it('files an estimated meal with numbers, today, at the moment it was said', async () => {
    modelSays({ destination: 'nutrition', title: 'Carbonara', calories: 720, protein: 28, carbs: 82, fat: 30 });

    const body = await post('had a carbonara for lunch');

    expect(await store.getMeal(body.recordId)).toMatchObject({
      name: 'Carbonara', time: '12:00', calories: 720, protein: 28, carbs: 82, fat: 30, estimated: true,
    });
    expect((await store.getDailyLog('2026-09-24')).meals).toHaveLength(1);
  });

  it('files "last night" on yesterday, with no time rather than an invented one', async () => {
    modelSays({ destination: 'nutrition', title: 'Pizza', calories: 900, protein: 35, carbs: 110, fat: 32, date: '2026-09-23' });

    const body = await post('last night I had pizza');

    expect((await store.getDailyLog('2026-09-23')).meals).toEqual([
      expect.objectContaining({ id: body.recordId, name: 'Pizza', time: null }),
    ]);
  });

  it('keeps a time the sentence said', async () => {
    modelSays({ destination: 'nutrition', title: 'Porridge', calories: 380, protein: 12, carbs: 62, fat: 9, time: '08:30' });

    const body = await post('porridge at half past eight');

    expect((await store.getMeal(body.recordId))?.time).toBe('08:30');
  });

  it('stores a number out of range as unknown, and keeps the others', async () => {
    modelSays({ destination: 'nutrition', title: 'Pizza', calories: 90000, protein: 35, carbs: 110, fat: 32 });

    const body = await post('had a pizza');

    expect(await store.getMeal(body.recordId)).toMatchObject({ calories: null, protein: 35, estimated: true });
  });
});

/** @param {string} id @param {string} destination */
function refile(id, destination) {
  return captureIdRoute.PATCH(
    new Request('http://localhost/api/captures/' + id, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ destination }),
    }),
    { params: Promise.resolve({ id }) }
  );
}

describe('Refile into health with a model', () => {
  it('files the weight the model reads, on the day it places it', async () => {
    const capture = await store.createCapture({ text: 'ieri settantaquattro e due', destination: 'memory' });
    modelSays({ destination: 'health', weight: 74.2, date: '2026-09-23' });

    const body = await (await refile(capture.id, 'health')).json();

    expect(mockCreate.mock.calls[0][0].model).toBe('claude-test-classify');
    expect(mockCreate.mock.calls[0][0].tools[0].input_schema.properties.destination.enum).toEqual(['health']);
    expect((await store.getDailyLog('2026-09-23')).measurements).toEqual([
      expect.objectContaining({ id: body.recordId, value: 74.2, recordedAt: null }),
    ]);
  });
});

describe('Refile into nutrition with a model', () => {
  it('reads "last night" from the day the sentence was said, not the day it is refiled', async () => {
    vi.setSystemTime(new Date('2026-09-21T07:00:00Z'));
    const capture = await store.createCapture({ text: 'last night I had pizza', destination: 'memory' });
    vi.setSystemTime(NOON);
    modelSays({ destination: 'nutrition', title: 'Pizza', calories: 900, date: '2026-09-20' });

    const body = await (await refile(capture.id, 'nutrition')).json();

    expect(mockCreate.mock.calls[0][0].system).toContain('2026-09-21');
    expect((await store.getDailyLog('2026-09-20')).meals).toEqual([
      expect.objectContaining({ id: body.recordId, name: 'Pizza', time: null }),
    ]);
  });

  it('does not ask the model when the refile is refused', async () => {
    const capture = await store.createCapture({ text: 'had a carbonara', destination: 'nutrition' });
    const meal = await store.fileCaptureAsMeal(capture);
    vi.setSystemTime(NOON.getTime() + 60_000);
    await store.updateMeal(meal.id, { name: 'Carbonara' });

    const response = await refile(capture.id, 'task');
    expect(response.status).toBe(400);
    const again = await refile(capture.id, 'nutrition');
    expect(again.status).toBe(400);

    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('files an estimated meal', async () => {
    const capture = await store.createCapture({ text: 'had a carbonara for lunch', destination: 'memory' });
    modelSays({ destination: 'nutrition', title: 'Carbonara', calories: 720, protein: 28, carbs: 82, fat: 30 });

    const response = await captureIdRoute.PATCH(
      new Request('http://localhost/api/captures/' + capture.id, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ destination: 'nutrition' }),
      }),
      { params: Promise.resolve({ id: capture.id }) }
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(await store.getMeal(body.recordId)).toMatchObject({ name: 'Carbonara', calories: 720, estimated: true });
  });
});

describe('POST /api/capture with a model: a finance sentence (ADR 0026)', () => {
  /**
   * The transaction a capture produced, read back through the store. Money
   * the model read is proposed, not spent (ADR 0080): accepted here first.
   */
  async function produced(/** @type {{ recordId: string | null, proposal?: { actionId: string } | null }} */ answer) {
    if (answer.recordId !== null) return store.getTransaction(answer.recordId);
    if (answer.proposal === null || answer.proposal === undefined) return null;
    expect(await registry.acceptProposal(answer.proposal.actionId)).toEqual({ ok: true });
    const accepted = await store.getActionRecord(answer.proposal.actionId);
    return accepted?.recordRef ? store.getTransaction(accepted.recordRef) : null;
  }

  beforeEach(async () => {
    await store.updateProfile({ defaultAccountId: 'account_seed_current' });
  });

  it('files spending on the default account, in the category the model chose, dated the day it was said', async () => {
    modelSays({ destination: 'finance', amount: 18.4, direction: 'out', categoryId: 'cat_groceries', title: 'Supermarket' });

    const answer = await post('spent 18,40 at the supermarket');
    // Proposed: nothing is spent until it is accepted, and the receipt says so.
    expect(answer).toMatchObject({ recordId: null, note: 'proposed, waiting for you on Home', proposal: { text: 'Spent 18.40 — Supermarket' } });
    expect((await store.getTransactions()).filter((row) => row.description === 'Supermarket')).toEqual([]);

    const transaction = await produced(answer);
    expect(transaction).toMatchObject({
      amount: -1840, accountId: 'account_seed_current', categoryId: 'cat_groceries', description: 'Supermarket',
      date: '2026-09-24', counterAccountId: null, source: 'capture',
    });
    const capture = await store.getProducingCapture(/** @type {string} */ (transaction?.id));
    expect(capture?.text).toBe('spent 18,40 at the supermarket');
  });

  it('files on the account the sentence names when it is one of yours', async () => {
    modelSays({ destination: 'finance', amount: 50, direction: 'out', account: 'emergency SAVINGS' });

    expect((await produced(await post('took 50 from emergency savings for the plumber')))?.accountId).toBe('account_seed_savings');
  });

  it('reads a refund or income as money in', async () => {
    modelSays({ destination: 'finance', amount: 30, direction: 'in', categoryId: 'cat_groceries' });

    expect((await produced(await post('got 30 back for the shoes')))?.amount).toBe(3000);
  });

  it('leaves the category empty when the model chose none, so it shows as uncategorised', async () => {
    modelSays({ destination: 'finance', amount: 12, direction: 'out' });

    expect((await produced(await post('spent 12 on something')))?.categoryId).toBeNull();
  });

  it('ignores a category or an account the model invented', async () => {
    modelSays({ destination: 'finance', amount: 12, direction: 'out', categoryId: 'cat_made_up', account: 'Swiss vault' });

    expect(await produced(await post('spent 12 on something'))).toMatchObject({ categoryId: null, accountId: 'account_seed_current' });
  });

  it('discards a proposed expense, writing nothing, and keeps the capture', async () => {
    modelSays({ destination: 'finance', amount: 12, direction: 'out' });
    const answer = await post('spent 12 on something');
    expect(await registry.discardProposal(/** @type {string} */ (answer.proposal?.actionId))).toEqual({ ok: true });
    expect((await store.getTransactions()).filter((row) => row.source === 'capture')).toEqual([]);
    expect(await registry.pendingProposals()).toEqual([]);
  });

  it('stays a capture and a memory when the sentence names no amount', async () => {
    modelSays({ destination: 'finance', direction: 'out' });
    const before = (await store.getTransactions()).length;

    const answer = await post('I should check what the gym costs');

    expect(answer).toMatchObject({ destination: 'finance', recordId: null });
    expect(await store.getTransactions()).toHaveLength(before);
    expect((await store.getMemoryEntries()).some((entry) => entry.content === 'I should check what the gym costs')).toBe(true);
  });

  it('stays a capture and a memory when no account is named and there is no default', async () => {
    await store.updateProfile({ defaultAccountId: null });
    modelSays({ destination: 'finance', amount: 18.4, direction: 'out' });
    const before = (await store.getTransactions()).length;

    const answer = await post('spent 18,40 at the supermarket');

    expect(answer.recordId).toBeNull();
    expect(await store.getTransactions()).toHaveLength(before);
  });

  it('refiles a capture into finance, reading the amount again', async () => {
    modelSays({ destination: 'task', title: 'Pay the plumber 80' });
    const answer = await post('paid the plumber 80');
    modelSays({ destination: 'finance', amount: 80, direction: 'out', categoryId: 'cat_rent' });

    const response = await captureIdRoute.PATCH(
      new Request('http://localhost/api/captures/x', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ destination: 'finance' }),
      }),
      { params: Promise.resolve({ id: (await store.getProducingCapture(answer.recordId))?.id ?? '' }) }
    );
    const { recordId } = await response.json();

    expect(await store.getTransaction(recordId)).toMatchObject({ amount: -8000, categoryId: 'cat_rent' });
  });
});
