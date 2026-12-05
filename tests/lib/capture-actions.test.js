/**
 * A capture is filed through the action registry (ADR 0037): one `capture.*`
 * action, made under the capture as its origin, kept as an action record
 * and undone like any other -- while the receipt, the record, its link and
 * the capture log's Undo stay as they were. Rules only: no key is set, so
 * no model is reached. Run against the seed in a throwaway DATA_DIR.
 */

import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

/** @type {string} */
let sandbox;
/** @type {typeof import('@/lib/capture.js')} */
let capture;
/** @type {typeof import('@/lib/actions/registry.js')} */
let registry;
/** @type {typeof import('@/lib/store.js')} */
let store;

beforeAll(async () => {
  sandbox = await mkdtemp(path.join(tmpdir(), 'personalos-capture-actions-'));
  await cp('data/seed.json', path.join(sandbox, 'seed.json'));
  process.env.DATA_DIR = sandbox;
  delete process.env.ANTHROPIC_API_KEY;
  capture = await import('@/lib/capture.js');
  registry = await import('@/lib/actions/registry.js');
  store = await import('@/lib/store.js');
});

afterAll(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

beforeEach(async () => {
  await store.resetToSeed();
});

/**
 * @param {string} text
 * @param {string} chosen
 */
function file(text, chosen) {
  return capture.fileCapture({ text, origin: 'bar', chosen });
}

/** @param {string} captureId the capture's action records */
async function recordsOf(captureId) {
  return (await store.getActionRecords({ origin: { type: 'capture', id: captureId } })).filter((record) => record.origin.id === captureId);
}

/** @param {string} text */
async function captureSaying(text) {
  const found = (await store.getCaptures()).find((row) => row.text === text);
  if (found === undefined) throw new Error('no capture saying ' + text);
  return found;
}

describe('a capture filed through the registry', () => {
  it('files a task as one capture.task action under the capture, the receipt as before', async () => {
    const receipt = await file('Chiamare il commercialista', 'task');
    expect(receipt).toMatchObject({ destination: 'task', route: 'rules' });
    expect(receipt.recordId).toEqual(expect.any(String));

    const said = await captureSaying('Chiamare il commercialista');
    const records = await recordsOf(said.id);
    expect(records).toEqual([
      expect.objectContaining({ name: 'capture.task', status: 'done', recordRef: receipt.recordId, source: 'capture', origin: { type: 'capture', id: said.id } }),
    ]);
    expect((await store.getCaptureProducedRecord(said))?.id).toBe(receipt.recordId);
  });

  it('is undone from its record: the task goes, the capture and its memory stay', async () => {
    const receipt = await file('Comprare il latte', 'task');
    const said = await captureSaying('Comprare il latte');
    const [record] = await recordsOf(said.id);
    expect(await registry.undoAction(record.id)).toEqual({ ok: true });
    expect(await store.getTask(/** @type {string} */ (receipt.recordId))).toBeNull();
    expect(await store.getCapture(said.id)).not.toBeNull();
    expect(await store.getCaptureProducedRecord(said)).toBeNull();
  });

  it('is no longer undone from its record once the capture log undid it', async () => {
    await file('Rinnovare il passaporto', 'task');
    const said = await captureSaying('Rinnovare il passaporto');
    await store.undoCaptureFiling(said.id);
    const [record] = await recordsOf(said.id);
    expect(await registry.undoAction(record.id)).toMatchObject({ ok: false, reason: 'locked' });
  });

  it('files nothing more, and keeps the capture and its memory, when the money has no account to land on', async () => {
    const receipt = await file('Pranzo 12,50 euro', 'finance');
    expect(receipt).toMatchObject({ destination: 'finance', recordId: null, note: 'no transaction filed' });
    const said = await captureSaying('Pranzo 12,50 euro');
    expect(await recordsOf(said.id)).toEqual([]);
    expect((await store.getMemoryEntries()).some((entry) => entry.content === 'Pranzo 12,50 euro')).toBe(true);
  });

  it('files the money on the default account once there is one', async () => {
    await store.updateProfile({ defaultAccountId: 'account_seed_current' });
    const receipt = await file('Pranzo 12,50 euro', 'finance');
    expect(receipt).toMatchObject({ destination: 'finance', note: expect.stringContaining('12.50') });
    const said = await captureSaying('Pranzo 12,50 euro');
    expect((await recordsOf(said.id)).map((record) => record.name)).toEqual(['capture.expense']);
  });

  it('keeps no action for a sentence that is only a memory', async () => {
    await file('Il cielo era bellissimo stasera', 'memory');
    const said = await captureSaying('Il cielo era bellissimo stasera');
    expect(await recordsOf(said.id)).toEqual([]);
  });
});
