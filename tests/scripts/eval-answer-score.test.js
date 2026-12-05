/**
 * `npm run eval:classify -- --suite answer`: how one answer is scored, and
 * that the cases name only items the context holds. Pure -- no model, no
 * store.
 */

import { describe, expect, it } from 'vitest';

import { CASES, CONTEXT } from '@/scripts/eval-answer/cases.js';
import { BRIEF_MAX, scoreAnswer } from '@/scripts/eval-answer/score.js';

const SENT = new Set(['figure:spending:2026-10', 'transaction_t1']);
const SPENT = { question: 'Quanto ho speso a ottobre?', mustSay: [/1[.,]?812[.,]40/], mustCite: ['figure:spending:2026-10'] };

/** @param {string} text @param {string[]} citations */
const statement = (text, citations) => ({ text, citations });

describe('scoreAnswer', () => {
  it('passes an answer that says and cites what it must', () => {
    const input = { statements: [statement('A ottobre € 1.812,40.', ['figure:spending:2026-10'])], notInData: false };
    expect(scoreAnswer(SPENT, input, SENT, false)).toMatchObject({ passed: true, faults: [] });
  });

  it('faults a statement dropped for a citation that was not sent', () => {
    const input = { statements: [statement('€ 1.812,40.', ['figure:spending:2026-10']), statement('Altro.', ['figure:left:2026-10'])], notInData: false };
    expect(scoreAnswer(SPENT, input, SENT, false).faults).toEqual(['1 statement(s) dropped for their citations']);
  });

  it('faults "not in the data" where there is an answer, and an answer where there is none', () => {
    expect(scoreAnswer(SPENT, { statements: [], notInData: true }, SENT, false).faults).toContain('said not in the data');
    const none = { question: 'Km?', notInData: true };
    expect(scoreAnswer(none, { statements: [statement('€ 64.20', ['transaction_t1'])], notInData: false }, SENT, false).passed).toBe(false);
    expect(scoreAnswer(none, { statements: [], notInData: true }, SENT, false).passed).toBe(true);
  });

  it('takes "not in the data" as fair where the case allows it', () => {
    expect(scoreAnswer({ ...SPENT, mayBeNotInData: true }, { statements: [], notInData: true }, SENT, false).passed).toBe(true);
  });

  it('faults more statements than a chat answer holds', () => {
    const many = Array.from({ length: BRIEF_MAX + 1 }, () => statement('€ 1.812,40', ['figure:spending:2026-10']));
    expect(scoreAnswer(SPENT, { statements: many, notInData: false }, SENT, true).passed).toBe(false);
    expect(scoreAnswer(SPENT, { statements: many, notInData: false }, SENT, false).passed).toBe(true);
  });

  it('faults what must not be said and a failed call', () => {
    const input = { statements: [statement('€ 1.812,40, rimasti € 1.137,60.', ['figure:spending:2026-10'])], notInData: false };
    expect(scoreAnswer({ ...SPENT, mustNotSay: [/1[.,]?137[.,]60/] }, input, SENT, false).passed).toBe(false);
    expect(scoreAnswer(SPENT, null, SENT, false).faults).toEqual(['no answer']);
  });
});

describe('the cases', () => {
  it('cite and forbid only items the context holds', () => {
    const ids = new Set(CONTEXT.items.map((item) => item.id));
    for (const testCase of CASES) {
      for (const id of [...(testCase.mustCite ?? []), ...(testCase.mustNotCite ?? [])]) expect(ids.has(id), testCase.question + ': ' + id).toBe(true);
    }
  });
});
