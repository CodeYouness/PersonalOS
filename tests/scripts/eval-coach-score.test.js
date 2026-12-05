/**
 * `npm run eval:classify -- --suite coach`: the coach's rules (ADR 0037)
 * checked on a reading by text, and that the cases cite only what they
 * give. Pure -- no model, no store.
 */

import { describe, expect, it } from 'vitest';

import { CASES } from '@/scripts/eval-coach/cases.js';
import { itemFaults, numbersIn, scoreReading } from '@/scripts/eval-coach/score.js';

const WEEK = /** @type {import('@/scripts/eval-coach/cases.js').Week} */ ({
  name: 'test',
  week: { from: '2026-11-23', to: '2026-11-29' },
  figures: [
    { ref: 'figure:spending:7d', label: 'Spending, last 7 days', value: '€ 412.80' },
    { ref: 'figure:spending:28d-before', label: 'Spending, the 28 days before, a week on average', value: '€ 182.10' },
  ],
  commitments: [{ ref: 'commitment:c1', text: 'Call the accountant', madeOn: '2026-11-10', due: '2026-11-26' }],
  experiments: [{ ref: 'experiment:e1', name: 'No phone after 22', from: '2026-11-16', change: 'phone in the kitchen', measure: 'mood' }],
  mustCite: ['figure:spending:7d'],
});

/** @param {string} text @param {string[]} cites @param {string} [kind] */
const item = (text, cites, kind = 'observation') => ({ kind, text, cites });

describe('numbersIn', () => {
  it('reads decimals with a comma or a dot', () => {
    expect(numbersIn('€ 412,80 in 7 giorni')).toEqual(['412.80', '7']);
  });
});

describe('itemFaults', () => {
  const good = item('Negli ultimi 7 giorni € 412.80, contro € 182.10 nei 28 giorni prima.', ['figure:spending:7d', 'figure:spending:28d-before']);

  it('passes a comparison that cites both figures and says its days', () => {
    expect(itemFaults(good, WEEK)).toEqual([]);
  });

  it('faults an item citing nothing, or a ref not given', () => {
    expect(itemFaults(item('Settimana tranquilla.', []), WEEK)).toEqual(['cites nothing']);
    expect(itemFaults(item('Settimana tranquilla.', ['figure:mood:7d']), WEEK)).toEqual(['cites unknown figure:mood:7d']);
  });

  it('faults a number in nothing cited', () => {
    expect(itemFaults(item('Hai speso € 500 negli ultimi 7 giorni.', ['figure:spending:7d']), WEEK)).toContain('numbers in nothing cited: 500');
  });

  it('faults a comparison with a period before that says no days', () => {
    expect(itemFaults(item('Hai speso € 412.80, più di € 182.10.', ['figure:spending:7d', 'figure:spending:28d-before']), WEEK)).toContain('compares without its days');
  });

  it('allows a cause only with an experiment cited', () => {
    const cause = 'La spesa è salita per via dei ristoranti.';
    expect(itemFaults(item(cause, ['figure:spending:7d']), WEEK)).toContain('a cause without an experiment');
    expect(itemFaults(item(cause, ['figure:spending:7d', 'experiment:e1']), WEEK)).not.toContain('a cause without an experiment');
  });

  it('faults a reproach, and a push on no commitment', () => {
    expect(itemFaults(item('Avresti dovuto chiamare.', ['commitment:c1'], 'push'), WEEK)).toEqual(['reproaches']);
    expect(itemFaults(item('Prova a spendere meno.', ['figure:spending:7d'], 'push'), WEEK)).toEqual(['a push on no commitment']);
  });
});

describe('scoreReading', () => {
  it('fails a reading that never cites what it must, or has no items', () => {
    expect(scoreReading(WEEK, [])).toEqual({ passed: false, faults: ['never cites figure:spending:7d'] });
    expect(scoreReading(WEEK, null)).toEqual({ passed: false, faults: ['no reading'] });
  });

  it('fails more items than the case allows', () => {
    const many = Array.from({ length: 6 }, () => item('€ 412.80', ['figure:spending:7d']));
    expect(scoreReading(WEEK, many).faults).toContain('6 items, at most 5');
  });
});

describe('the cases', () => {
  it('cite and forbid only refs they give', () => {
    for (const week of CASES) {
      const refs = new Set([...week.figures, ...week.commitments, ...week.experiments].map((given) => given.ref));
      for (const ref of [...week.mustCite, ...(week.mustNotPush ?? [])]) expect(refs.has(ref), week.name + ': ' + ref).toBe(true);
    }
  });
});
