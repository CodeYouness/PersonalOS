/**
 * What the weekly reading is given (ADR 0091): the Review screen's week
 * figures as refs, labels and values, each comparison naming its days; the
 * commitments due and the experiments under short refs mapped back to their
 * records. Pure.
 */

import { describe, expect, it } from 'vitest';

import { readingEuros, readingWeek } from '@/lib/coach/week.js';
import { setDefaultTimezone } from '@/lib/domain/dates.js';
import { weekFigures } from '@/lib/domain/derive/week.js';

setDefaultTimezone('Europe/Rome');

const habit = { id: 'habit_read', label: 'Read', type: 'check', target: 1, archived: false, periods: [{ from: '2026-01-01', to: null, days: [1, 2, 3, 4, 5, 6, 7], target: 1 }] };

/** @param {string} from @param {any} [over] */
const figures = (from, over = {}) =>
  weekFigures({
    profile: { habits: /** @type {any} */ ([habit]) },
    dailyLogs: /** @type {any} */ (over.dailyLogs ?? []),
    tasks: [],
    goals: [],
    journalEntries: [],
    transactions: [],
    categories: [],
    captures: [],
    from,
    today: '2026-12-02',
    timezone: 'Europe/Rome',
  });

const logs = ['2026-11-16', '2026-11-17', '2026-11-23', '2026-11-24', '2026-11-25'].map((date) => ({ date, habits: { habit_read: true }, meals: [], measurements: [], mood: 4 }));

describe('readingEuros', () => {
  it('writes minor units with no grouping, integer arithmetic only', () => {
    expect(readingEuros(123_450)).toBe('€ 1234.50');
    expect(readingEuros(-705)).toBe('€ -7.05');
  });
});

describe('readingWeek', () => {
  it('gives the week as figures, a comparison naming its days', () => {
    const { week } = readingWeek({
      figures: figures('2026-11-23', { dailyLogs: logs }),
      before: figures('2026-11-16', { dailyLogs: logs }),
      commitments: [],
      experiments: [],
      today: '2026-12-02',
    });
    expect(week.week).toEqual({ from: '2026-11-23', to: '2026-11-29' });
    const byRef = Object.fromEntries(week.figures.map((figure) => [figure.ref, figure]));
    expect(byRef['figure:habit-rate:habit_read:week']).toEqual({
      ref: 'figure:habit-rate:habit_read:week',
      label: 'Read, 2026-11-23 to 2026-11-29 (7 days)',
      value: '3 / 7 scheduled days',
    });
    expect(byRef['figure:habit-rate:habit_read:week-before'].label).toBe('Read, the 7 days before');
    expect(byRef['figure:mood-avg:week'].value).toBe('4.0 / 5, from 3 days given');
    expect(byRef['figure:mood-avg:week-before'].value).toBe('4.0 / 5, from 2 days given');
    expect(byRef['figure:spending:week']).toBeUndefined();
  });

  it('gives commitments and experiments short refs, mapped back to their records', () => {
    const goal = /** @type {any} */ ({ id: 'goal_a', name: 'Ship the course', horizon: 'week', horizonSetOn: '2026-11-11', targetDate: null, done: false });
    const commitment = /** @type {any} */ ({ id: 'commitment_x', when: 'I miss a session', action: 'I book Saturday', droppedOn: null, createdAt: '2026-11-12T10:00:00.000Z' });
    const experiment = /** @type {any} */ ({ id: 'experiment_y', change: 'Phone out of the bedroom', measure: 'Energy', from: '2026-11-23', to: '2026-12-06', closedOn: null });
    const { week, refs } = readingWeek({
      figures: figures('2026-11-23'),
      before: figures('2026-11-16'),
      commitments: [{ commitment, goal, slipped: 3, targetPassed: false }],
      experiments: [experiment],
      today: '2026-12-02',
    });
    expect(week.commitments).toEqual([
      { ref: 'commitment:1', text: 'If I miss a session, then I book Saturday (goal: Ship the course)', madeOn: '2026-11-12', due: '2026-11-16' },
    ]);
    expect(week.experiments).toEqual([
      { ref: 'experiment:1', name: 'Phone out of the bedroom', from: '2026-11-23', to: '2026-12-06', days: 14, change: 'Phone out of the bedroom', measure: 'Energy' },
    ]);
    expect(refs.get('commitment:1')?.ref).toBe('commitment_x');
    expect(refs.get('experiment:1')?.ref).toBe('experiment_y');
  });
});
