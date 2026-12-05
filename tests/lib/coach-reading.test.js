/**
 * The weekly reading's checks (ADR 0091): an item the model writes is kept
 * on screen only if it keeps the coach's rules and cites what it was given;
 * the rest are dropped and counted. Pure: `checkReading` takes the tool
 * call's input.
 */

import { describe, expect, it } from 'vitest';

import { checkReading } from '@/lib/coach/reading.js';

const week = {
  week: { from: '2026-11-23', to: '2026-11-29' },
  figures: [
    { ref: 'figure:spending:week', label: 'Spending, 2026-11-23 to 2026-11-29 (7 days)', value: '€ 412.80' },
    { ref: 'figure:spending:weeks-before', label: 'Spending a week on average, the 28 days before', value: '€ 182.10' },
  ],
  commitments: [{ ref: 'commitment:1', text: 'If I miss a session, then I book Saturday (goal: Run)', madeOn: '2026-11-12', due: '2026-11-16' }],
  experiments: [],
};
const refs = new Map([
  ['figure:spending:week', { ref: 'figure:spending:week', label: 'Spending: € 412.80' }],
  ['figure:spending:weeks-before', { ref: 'figure:spending:weeks-before', label: 'Before: € 182.10' }],
  ['commitment:1', { ref: 'commitment_x', label: 'If I miss a session, then I book Saturday' }],
]);
const none = { kept: /** @type {string[]} */ ([]), discarded: /** @type {string[]} */ ([]) };

/** @param {unknown[]} items */
const check = (items, said = none) => checkReading({ items }, { week, refs }, said);

describe('checkReading', () => {
  it('keeps an item that cites what it was given, mapping a short ref back to its record', () => {
    const push = { kind: 'push', text: 'L’obiettivo Run è slittato: prenota sabato mattina?', cites: ['commitment:1'] };
    expect(check([push])).toEqual({
      items: [{ kind: 'push', text: push.text, cites: [{ ref: 'commitment_x', label: 'If I miss a session, then I book Saturday' }] }],
      dropped: 0,
    });
  });

  it('drops and counts what breaks a rule: no cite, an unknown one, a number from nowhere, a cause, a reproach, a push on no commitment, an unknown kind', () => {
    const result = check([
      { kind: 'observation', text: 'Settimana tranquilla.', cites: [] },
      { kind: 'observation', text: 'Spesa alta.', cites: ['figure:mood:week'] },
      { kind: 'observation', text: 'Hai speso € 500.', cites: ['figure:spending:week'] },
      { kind: 'observation', text: 'Hai speso € 412.80 per via del lavoro.', cites: ['figure:spending:week'] },
      { kind: 'proposal', text: 'Dovresti spendere meno.', cites: ['figure:spending:week'] },
      { kind: 'push', text: 'Spendi meno.', cites: ['figure:spending:week'] },
      { kind: 'verdict', text: 'Bene.', cites: ['figure:spending:week'] },
      'not an item',
    ]);
    expect(result).toEqual({ items: [], dropped: 8 });
  });

  it('does not say again what was kept or discarded about the week', () => {
    const item = { kind: 'observation', text: 'Hai speso € 412.80 in 7 giorni, più dei € 182.10 dei 28 giorni prima.', cites: ['figure:spending:week', 'figure:spending:weeks-before'] };
    expect(check([item]).items).toHaveLength(1);
    expect(check([item], { kept: [], discarded: [item.text.toUpperCase()] })).toEqual({ items: [], dropped: 1 });
  });

  it('reads a reply with no items as an empty reading', () => {
    expect(checkReading({}, { week, refs }, none)).toEqual({ items: [], dropped: 0 });
  });
});
