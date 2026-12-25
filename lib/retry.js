/**
 * Trying again after a failure that a wait may cure: a machine that has just
 * woken up and has no network yet (ADR 0102), or an `sc` that lost it (ADR
 * 0099). One implementation, so every scheduled job that reaches the network
 * waits the same way.
 *
 * What may be tried again is the caller's to say, and only work that is safe
 * to repeat is passed here.
 */

/** How long to wait before each new try. */
export const RETRY_DELAYS_MS = Object.freeze([30_000, 120_000]);

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @template T
 * @param {() => Promise<T>} work
 * @param {object} options
 * @param {(error: unknown) => boolean} options.isRetryable
 * @param {readonly number[]} [options.delaysMs] one wait per new try
 * @param {(ms: number) => Promise<void>} [options.wait] a test passes one that does not wait
 * @returns {Promise<T>} rejects with the last failure
 */
export async function withRetries(work, { isRetryable, delaysMs = RETRY_DELAYS_MS, wait = sleep }) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      if (!isRetryable(error) || attempt >= delaysMs.length) throw error;
      await wait(delaysMs[attempt]);
    }
  }
}
