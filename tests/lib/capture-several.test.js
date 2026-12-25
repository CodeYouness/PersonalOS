/**
 * A sentence naming several things files one record for each (ADR 0101), and
 * the capture log's corrections act on all of them. The model is a fake: no
 * test calls a real one.
 */

import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/** @type {Record<string, unknown>} */
let answer;
/** @type {any} */
let asked;
const callTool = vi.fn(async (request) => {
  asked = request;
  return { input: answer, stopReason: 'tool_use', usage: null };
});
vi.mock('@/lib/ai/provider.js', () => ({ callTool }));

/** @type {string} */
let sandbox;
/** @type {typeof import('@/lib/capture.js')} */
let capture;
/** @type {typeof import('@/lib/store.js')} */
let store;
/** @type {typeof import('@/lib/classify.js')} */
let classifier;

beforeAll(async () => {
  sandbox = await mkdtemp(path.join(tmpdir(), 'personalos-several-'));
  await cp('data/seed.json', path.join(sandbox, 'seed.json'));
  process.env.DATA_DIR = sandbox;
  process.env.ANTHROPIC_API_KEY = 'test-key';
  capture = await import('@/lib/capture.js');
  store = await import('@/lib/store.js');
  classifier = await import('@/lib/classify.js');
});

afterAll(async () => {
  delete process.env.ANTHROPIC_API_KEY;
  await rm(sandbox, { recursive: true, force: true });
});

beforeEach(async () => {
  await store.resetToSeed();
  answer = {
    destination: 'task',
    title: 'Comprare i regali',
    more: [
      { destination: 'people', title: 'Scrivere a Zoe', date: '2026-06-17' },
      { destination: 'goals', title: 'Imparare il tedesco' },
    ],
  };
});

const TEXT = 'comprare i regali, scrivere a Zoe mercoledì e imparare il tedesco';
const file = () => capture.fileCapture({ text: TEXT, origin: 'telegram', saidAt: '2026-06-15T10:00:00.000Z', clientId: 'telegram:1' });
const said = async () => /** @type {any} */ ((await store.getCaptures()).find((row) => row.text === TEXT));

describe('a sentence naming several things', () => {
  it('files each, in order, and says how many', async () => {
    const zoe = await store.createPerson({ name: 'Zoe' });
    const receipt = await file();
    expect(receipt).toMatchObject({ destination: 'task', filedCount: 3, note: '3 things filed' });

    const records = await store.getCaptureProducedRecords(await said());
    expect(records.map((record) => ('title' in record ? record.title : /** @type {any} */ (record).name))).toEqual(['Comprare i regali', 'Scrivere a Zoe', 'Imparare il tedesco']);
    expect(records[0].id).toBe(receipt.recordId);
    // The person is on the task that names them, not on the others.
    expect(await store.getRelated(records[1].id, 'involves')).toEqual([zoe.id]);
    expect(await store.getRelated(records[0].id, 'involves')).toEqual([]);
  });

  it('answers a resend with the same receipt and files nothing again', async () => {
    const first = await file();
    const tasks = (await store.getTasks()).length;
    expect(await file()).toMatchObject({ recordId: first.recordId, filedCount: 3 });
    expect((await store.getTasks()).length).toBe(tasks);
  });

  it('is undone whole, and not at all once one of them was touched', async () => {
    await file();
    const records = await store.getCaptureProducedRecords(await said());
    await store.completeTask(records[1].id);
    await expect(store.undoCaptureFiling((await said()).id)).rejects.toThrow(/touched/);
    expect(await store.getCaptureProducedRecords(await said())).toHaveLength(3);
  });

  it('takes every one back on Undo', async () => {
    await file();
    await store.undoCaptureFiling((await said()).id);
    expect(await store.getCaptureProducedRecords(await said())).toEqual([]);
  });

  it('files the other things beside money that waits as a proposal', async () => {
    answer = { destination: 'finance', title: 'Pizza', amount: 10, more: [{ destination: 'task', title: 'Chiamare il dentista' }] };
    const receipt = await file();
    expect(receipt).toMatchObject({ recordId: null, filedCount: 1, proposal: { text: expect.stringContaining('Pizza') } });
    expect(await store.getCaptureProducedRecords(await said())).toEqual([expect.objectContaining({ title: 'Chiamare il dentista' })]);
  });
});

describe('what the model says of the others is checked', () => {
  const read = (/** @type {any} */ options = {}) => classifier.classifyWithModel('x', { model: 'm', saidOn: '2026-06-15', ...options });

  it('drops one with no title or a destination it may not have, and a day not ahead', async () => {
    answer = {
      destination: 'task',
      title: 'A',
      more: [null, 'B', { destination: 'finance', title: 'C' }, { destination: 'task', title: ' ' }, { destination: 'task', title: 'D', date: '2026-06-01' }],
    };
    expect((await read()).classification.more).toEqual([{ destination: 'task', fields: { title: 'D' } }]);
  });

  it('is absent when there is one thing, or when the destination was chosen', async () => {
    expect((await read({ destinations: ['task'] })).classification).not.toHaveProperty('more');
    expect(asked.tool.inputSchema.properties).not.toHaveProperty('more');
    answer = { destination: 'task', title: 'A' };
    expect((await read()).classification).not.toHaveProperty('more');
  });
});
