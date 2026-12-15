/**
 * One broker sync with its guards and SyncState bookkeeping. The script
 * (scripts/sync-scalable.js) and the scheduled job both call this.
 *
 * A refusal (demo finance rows present) throws `ScalableRefusal` and records
 * nothing: it is not a failed sync. Any other failure records an error state
 * that leaves `lastRunAt` at the last success and is rethrown.
 *
 * An `sc` failure of the network or the backend (exit 30; since `sc` v1.4.0
 * also a session refresh that lost the network and kept the session,
 * `refresh_retryable`) is tried again, twice, after a wait (ADR 0099). That
 * is safe because the sync reads everything before it writes anything.
 * Only the last failure is recorded.
 */

import { errorMessage } from '../../domain/error-message.js';
import { SCALABLE_SYNC_SOURCE } from '../../domain/derive/sync-staleness.js';
import { isRetryableScError } from './client.js';
import { syncScalable } from './sync.js';

/** How long to wait before each new try after a retryable `sc` failure. */
export const RETRY_DELAYS_MS = Object.freeze([30_000, 120_000]);

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The broker sync was refused before it started. */
export class ScalableRefusal extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'ScalableRefusal';
  }
}

/**
 * @param {object} options
 * @param {typeof import('../../store.js')} options.store
 * @param {import('./client.js').ScRunner} options.run
 * @param {boolean} [options.dryRun]
 * @param {readonly number[]} [options.retryDelaysMs] one wait per new try
 * @param {(ms: number) => Promise<void>} [options.wait] a test passes one that does not wait
 * @returns {Promise<import('./sync.js').SyncReport>}
 */
export async function runScalableSync({ store, run, dryRun = false, retryDelaysMs = RETRY_DELAYS_MS, wait = sleep }) {
  if (await store.hasDemoFinance()) {
    throw new ScalableRefusal('the demo finance rows are still in your data: run `npm run data:remove-demo-finance` first');
  }
  try {
    const result = await syncWithRetries({ run, store, dryRun }, retryDelaysMs, wait);
    if (!dryRun) {
      await store.updateSyncState(SCALABLE_SYNC_SOURCE, { lastRunAt: result.syncedAt, status: 'ok', error: '', itemCount: result.written });
    }
    return result;
  } catch (error) {
    const message = errorMessage(error);
    if (!dryRun) await store.updateSyncState(SCALABLE_SYNC_SOURCE, { status: 'error', error: message });
    throw error;
  }
}

/**
 * @param {{ run: import('./client.js').ScRunner, store: typeof import('../../store.js'), dryRun: boolean }} options
 * @param {readonly number[]} delays
 * @param {(ms: number) => Promise<void>} wait
 * @returns {Promise<import('./sync.js').SyncReport>}
 */
async function syncWithRetries(options, delays, wait) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await syncScalable(options);
    } catch (error) {
      if (!isRetryableScError(error) || attempt >= delays.length) throw error;
      await wait(delays[attempt]);
    }
  }
}
