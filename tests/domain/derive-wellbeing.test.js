/**
 * The WHO-5's numbers (ADR 0092): the raw sum times 4, out of 100, and
 * which month is this one and which was answered before it. Derived.
 */

import { describe, expect, it } from 'vitest';

import { wellbeingNow, wellbeingScore } from '@/lib/domain/derive/wellbeing.js';

/** @param {string} month @param {number[]} answers @returns {any} */
const check = (month, answers) => ({ id: 'wellbeing_' + month, month, answers });

describe('wellbeingScore', () => {
  it('is the raw score times 4, 0 to 100', () => {
    expect(wellbeingScore(check('2026-11', [0, 0, 0, 0, 0]))).toBe(0);
    expect(wellbeingScore(check('2026-11', [3, 4, 2, 3, 4]))).toBe(64);
    expect(wellbeingScore(check('2026-11', [5, 5, 5, 5, 5]))).toBe(100);
  });
});

describe('wellbeingNow', () => {
  it('finds this month and the last one answered before it', () => {
    const checks = [check('2026-08', [1, 1, 1, 1, 1]), check('2026-10', [2, 2, 2, 2, 2]), check('2026-12', [3, 3, 3, 3, 3])];
    expect(wellbeingNow(checks, '2026-12-05')).toEqual({ month: '2026-12', current: checks[2], previous: checks[1] });
    expect(wellbeingNow(checks.slice(0, 2), '2026-12-05')).toEqual({ month: '2026-12', current: null, previous: checks[1] });
    expect(wellbeingNow([], '2026-12-05')).toEqual({ month: '2026-12', current: null, previous: null });
  });
});
