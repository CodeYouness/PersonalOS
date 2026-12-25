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
import { withRetries } from '../../retry.js';
import { isRetryableScError } from './client.js';
import { syncScalable } from './sync.js';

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
export async function runScalableSync({ store, run, dryRun = false, retryDelaysMs, wait }) {
  if (await store.hasDemoFinance()) {
    throw new ScalableRefusal('the demo finance rows are still in your data: run `npm run data:remove-demo-finance` first');
  }
  try {
    const result = await withRetries(() => syncScalable({ run, store, dryRun }), { isRetryable: isRetryableScError, delaysMs: retryDelaysMs, wait });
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
