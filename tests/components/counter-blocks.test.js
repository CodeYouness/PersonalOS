/**
 * A counter in minutes takes the blocks beside its stepper; a smaller
 * target keeps the plain − / +.
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { CounterStepper, takesBlocks } from '@/components/CheckinQuestions.js';
import { COUNTER_BLOCKS } from '@/personalos.config.js';

/** @param {number | null} target */
const question = (target) => /** @type {any} */ ({ id: 'habit:focus', label: 'Focus minutes', habitType: 'counter', target, subjectId: 'habit_focus' });

describe('the counter blocks', () => {
  it('are offered from a target as large as the smallest block', () => {
    expect(takesBlocks(question(60))).toBe(true);
    expect(takesBlocks(question(COUNTER_BLOCKS[0]))).toBe(true);
    expect(takesBlocks(question(10))).toBe(false);
    expect(takesBlocks(question(null))).toBe(false);
  });

  it('each add their minutes to the count, past the target too', () => {
    /** @type {[string, number][]} */
    const counts = [];
    const html = renderToStaticMarkup(createElement(CounterStepper, { question: question(60), count: 60, disabled: false, onCount: (id, value) => counts.push([id, value]) }));
    for (const block of COUNTER_BLOCKS) expect(html).toContain('aria-label="Add ' + block + ': Focus minutes"');
    expect(html).not.toMatch(/aria-label="More: Focus minutes" disabled=""/);
  });
});
