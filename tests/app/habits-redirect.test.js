/**
 * The Habits screen is gone (ADR 0076): `/habits` redirects to the habits in
 * Review.
 */

import { describe, expect, it } from 'vitest';

import HabitsRedirect from '@/app/habits/page.js';

describe('/habits', () => {
  it('lands on the habits in Review', () => {
    let digest = '';
    try {
      HabitsRedirect();
    } catch (error) {
      digest = String(/** @type {any} */ (error).digest ?? '');
    }
    expect(digest.startsWith('NEXT_REDIRECT')).toBe(true);
    expect(digest.split(';')[2]).toBe('/review#habits');
  });
});
