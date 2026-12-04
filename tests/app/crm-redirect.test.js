/**
 * The CRM screen is gone (ADR 0074): `/crm` redirects to Today, so an
 * address saved before -- an answer's citation, a bookmark -- keeps landing.
 */

import { describe, expect, it } from 'vitest';

import CrmRedirect from '@/app/crm/page.js';

/**
 * Where the page sends you: `redirect()` throws, its digest naming the URL.
 *
 * @param {Record<string, string | string[]>} params
 * @returns {Promise<string>}
 */
async function target(params) {
  try {
    await CrmRedirect({ searchParams: Promise.resolve(params) });
  } catch (error) {
    const digest = String(/** @type {any} */ (error).digest ?? '');
    expect(digest.startsWith('NEXT_REDIRECT')).toBe(true);
    return digest.split(';')[2];
  }
  throw new Error('did not redirect');
}

describe('/crm', () => {
  it('opens a task over Today', async () => {
    expect(await target({ task: 'task_seed_1' })).toBe('/?task=task_seed_1');
    expect(await target({ view: 'person', task: 'task_seed_1' })).toBe('/?task=task_seed_1');
  });

  it('lands on Commitments otherwise', async () => {
    expect(await target({})).toBe('/#commitments');
    expect(await target({ view: 'person' })).toBe('/#commitments');
    expect(await target({ task: ['a', 'b'] })).toBe('/#commitments');
  });
});
