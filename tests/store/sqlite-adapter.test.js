/**
 * Runs the shared contract against the SQLite storage (ADR 0086): the same
 * domain rules on the same document, kept one row per record.
 */

import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll } from 'vitest';

import { runAdapterContract } from './adapter-contract.js';

/** @type {string} */
let sandbox;

beforeAll(async () => {
  sandbox = await mkdtemp(path.join(tmpdir(), 'personalos-sqlite-'));
  await cp('data/seed.json', path.join(sandbox, 'seed.json'));
  process.env.DATA_DIR = sandbox;
  process.env.PERSONALOS_STORAGE = 'sqlite';
});

afterAll(async () => {
  const { closeDatabase } = await import('@/lib/adapters/sqlite/database.js');
  closeDatabase();
  await rm(sandbox, { recursive: true, force: true });
});

runAdapterContract('sqlite', async () => {
  const { jsonAdapter } = await import('@/lib/adapters/json/index.js');
  return jsonAdapter;
});
