/**
 * Finances is Money (ADR 0075): `/finances` redirects to `/money` with every
 * parameter kept, so a saved address lands on the same view.
 */

import { describe, expect, it } from 'vitest';

import FinancesRedirect from '@/app/finances/page.js';

/**
 * @param {Record<string, string | string[]>} params
 * @returns {Promise<string>}
 */
async function target(params) {
  try {
    await FinancesRedirect({ searchParams: Promise.resolve(params) });
  } catch (error) {
    const digest = String(/** @type {any} */ (error).digest ?? '');
    expect(digest.startsWith('NEXT_REDIRECT')).toBe(true);
    return digest.split(';')[2];
  }
  throw new Error('did not redirect');
}

describe('/finances', () => {
  it('lands on Money', async () => {
    expect(await target({})).toBe('/money');
  });

  it('keeps every parameter', async () => {
    expect(await target({ month: '2026-03', account: 'acc_1', q: '12,50' })).toBe('/money?month=2026-03&account=acc_1&q=12%2C50');
    expect(await target({ tag: ['a', 'b'] })).toBe('/money?tag=a&tag=b');
  });
});
