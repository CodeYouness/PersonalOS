/**
 * `npm run eval:classify -- --suite categorise`: how a proposed category is
 * scored, and that the cases are written against the categories offered.
 * Pure -- no model, no store.
 */

import { describe, expect, it } from 'vitest';

import { CASES, CATEGORIES } from '@/scripts/eval-categorise/cases.js';
import { scoreKey, summariseRun } from '@/scripts/eval-categorise/score.js';

const GROCERIES = { item: { key: 'SHOP', sample: 'SHOP ####', direction: /** @type {const} */ ('out'), bankCategory: '' }, accept: ['cat_groceries'] };
const TRANSFER = { item: { key: 'MOVE', sample: 'MOVE ####', direction: /** @type {const} */ ('out'), bankCategory: '' }, accept: [null] };

describe('scoreKey', () => {
  it('takes an accepted category as right', () => {
    expect(scoreKey(GROCERIES, 'cat_groceries')).toBe('right');
  });

  it('takes no answer where a category is expected as declined, not wrong', () => {
    expect(scoreKey(GROCERIES, null)).toBe('declined');
  });

  it('takes a category where none is right as wrong', () => {
    expect(scoreKey(TRANSFER, 'cat_groceries')).toBe('wrong');
    expect(scoreKey(TRANSFER, null)).toBe('right');
  });
});

describe('summariseRun', () => {
  it('counts each outcome and lists what was not right', () => {
    const { counts, misses } = summariseRun([GROCERIES, TRANSFER], new Map([[1, 'cat_groceries']]));
    expect(counts).toEqual({ right: 0, declined: 1, wrong: 1 });
    expect(misses.map((miss) => miss.outcome)).toEqual(['declined', 'wrong']);
  });
});

describe('the cases', () => {
  const offered = new Set(CATEGORIES.filter((category) => !category.archived && category.parentId !== 'cat_hobby').map((category) => category.id));

  it('accept only categories that are offered, or none', () => {
    for (const testCase of CASES) {
      for (const answer of testCase.accept) {
        if (answer !== null) expect(offered.has(answer), testCase.item.key + ' accepts ' + answer).toBe(true);
      }
    }
  });

  it('give every key at least one accepted answer and no key twice in a direction', () => {
    const seen = new Set();
    for (const testCase of CASES) {
      expect(testCase.accept.length).toBeGreaterThan(0);
      const id = testCase.item.key + ' ' + testCase.item.direction;
      expect(seen.has(id), id).toBe(false);
      seen.add(id);
    }
  });
});
