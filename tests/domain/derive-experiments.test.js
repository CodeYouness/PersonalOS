/**
 * Where an experiment stands (ADR 0089): derived from its days, the day a
 * review closed it and today, never stored.
 */

import { describe, expect, it } from 'vitest';

import {
  challengeReading,
  challengeSummary,
  experimentDay,
  experimentLength,
  experimentStatus,
  experimentsForWeek,
  lastDayOf,
  spansOverlap,
} from '@/lib/domain/derive/experiments.js';

/** @param {Partial<import('@/lib/domain/types.js').Experiment>} [overrides] */
const experiment = (overrides = {}) => ({
  id: 'experiment_a',
  change: 'Phone out of the bedroom',
  measure: 'Energy',
  from: '2026-11-16',
  to: '2026-11-29',
  closedOn: null,
  verdict: null,
  note: '',
  createdAt: '2026-11-15T20:00:00.000Z',
  updatedAt: '2026-11-15T20:00:00.000Z',
  source: /** @type {const} */ ('user'),
  ...overrides,
});

describe('experimentStatus', () => {
  it('is planned before its first day, running through its last, due after until a review closes it', () => {
    expect(experimentStatus(experiment(), '2026-11-15')).toBe('planned');
    expect(experimentStatus(experiment(), '2026-11-16')).toBe('running');
    expect(experimentStatus(experiment(), '2026-11-29')).toBe('running');
    expect(experimentStatus(experiment(), '2026-11-30')).toBe('due');
    expect(experimentStatus(experiment({ closedOn: '2026-11-30', verdict: 'keep' }), '2026-11-30')).toBe('closed');
  });
});

describe('the days it covers', () => {
  it('counts both ends, as planned while open', () => {
    expect(experimentLength(experiment())).toBe(14);
    expect(lastDayOf(experiment())).toBe('2026-11-29');
  });

  it('ends on the day a review closed it early, and on its last day when closed after', () => {
    const early = experiment({ closedOn: '2026-11-22', verdict: 'drop' });
    expect(lastDayOf(early)).toBe('2026-11-22');
    expect(experimentLength(early)).toBe(7);
    expect(lastDayOf(experiment({ closedOn: '2026-12-01', verdict: 'keep' }))).toBe('2026-11-29');
  });

  it('says which of its days today is, or null outside them', () => {
    expect(experimentDay(experiment(), '2026-11-16')).toBe(1);
    expect(experimentDay(experiment(), '2026-11-20')).toBe(5);
    expect(experimentDay(experiment(), '2026-11-15')).toBeNull();
    expect(experimentDay(experiment(), '2026-11-30')).toBeNull();
  });
});

describe('spansOverlap', () => {
  it('is true when one day is shared, both ends counted', () => {
    expect(spansOverlap({ from: '2026-11-01', to: '2026-11-10' }, { from: '2026-11-10', to: '2026-11-20' })).toBe(true);
    expect(spansOverlap({ from: '2026-11-01', to: '2026-11-09' }, { from: '2026-11-10', to: '2026-11-20' })).toBe(false);
  });
});

describe('experimentsForWeek', () => {
  const week = { from: '2026-11-30', to: '2026-12-06' };

  it('shows every open one, and closed ones that ran in the week or were closed in it or the week after, oldest first', () => {
    const open = experiment({ id: 'experiment_open', from: '2026-12-10', to: '2026-12-20' });
    const closedInWeek = experiment({ id: 'experiment_closed_in', closedOn: '2026-11-30', verdict: 'keep' });
    const ranInWeek = experiment({ id: 'experiment_ran', from: '2026-11-25', to: '2026-12-02', closedOn: '2026-12-08', verdict: 'drop' });
    const closedWeekAfter = experiment({ id: 'experiment_reviewed', from: '2026-11-09', to: '2026-11-22', closedOn: '2026-12-13', verdict: 'keep' });
    const closedLater = experiment({ id: 'experiment_later', from: '2026-11-01', to: '2026-11-07', closedOn: '2026-12-14', verdict: 'keep' });
    const old = experiment({ id: 'experiment_old', from: '2026-10-01', to: '2026-10-14', closedOn: '2026-10-18', verdict: 'unclear' });

    expect(experimentsForWeek([open, old, ranInWeek, closedInWeek, closedWeekAfter, closedLater], week).map((e) => e.id)).toEqual([
      'experiment_reviewed',
      'experiment_closed_in',
      'experiment_ran',
      'experiment_open',
    ]);
  });
});

describe('challengeReading (ADR 0098)', () => {
  /** @param {string} id @param {'check' | 'counter'} type @param {object} [period] */
  const habit = (id, type, period = {}) => ({
    id,
    label: id,
    type,
    periods: [{ from: '2026-11-01', to: null, days: [1, 2, 3, 4, 5, 6, 7], target: type === 'counter' ? 10 : null, ...period }],
  });
  const phone = habit('habit_phone', 'check');
  const pages = habit('habit_pages', 'counter');
  /**
   * @param {string} date
   * @param {Record<string, boolean | number>} habits
   * @param {Record<string, string>} [skips]
   * @returns {import('@/lib/domain/types.js').DailyLog}
   */
  const log = (date, habits, skips = {}) =>
    /** @type {import('@/lib/domain/types.js').DailyLog} */ ({ date, habits, skips, meals: [], measurements: [], notes: [], mood: null, energy: null, time: null });
  const challenge = experiment({ from: '2026-11-16', to: '2026-11-20' });

  it('reads each day by the share of its habits kept, a full day only when every one was, and what is still to come', () => {
    const logs = [
      log('2026-11-16', { habit_phone: true, habit_pages: 10 }),
      log('2026-11-17', { habit_phone: true, habit_pages: 4 }),
      // the 18th: nothing said
      log('2026-11-19', { habit_phone: true, habit_pages: 12 }),
    ];
    const reading = challengeReading(challenge, [phone, pages], logs, '2026-11-19');

    expect(reading.days.map((d) => d.state)).toEqual(['full', 'mid', 'unrecorded', 'full', 'future']);
    expect(reading).toMatchObject({ day: 4, length: 5, fullDays: 2, run: 1 });
    expect(reading.habits.map(({ habit: h, kept, scheduled, today }) => [h.id, kept, scheduled, today])).toEqual([
      ['habit_phone', 3, 4, true],
      ['habit_pages', 2, 4, true],
    ]);
  });

  it('never holds today against the run while it is still going, and counts full days in a row up to it', () => {
    const logs = [log('2026-11-16', { habit_phone: true, habit_pages: 10 }), log('2026-11-17', { habit_phone: true, habit_pages: 10 }), log('2026-11-18', { habit_phone: true })];
    const reading = challengeReading(challenge, [phone, pages], logs, '2026-11-18');
    expect(reading.run).toBe(2);
    expect(reading.habits.map((h) => h.today)).toEqual([true, false]);
  });

  it('leaves out a day off and a paused habit, as a habit\'s rate does', () => {
    const weekdays = habit('habit_gym', 'check', { days: [1] }); // Mondays only; the 16th is one
    const logs = [log('2026-11-16', { habit_phone: true, habit_gym: true }), log('2026-11-17', { habit_phone: false }, { habit_phone: 'paused' })];
    const reading = challengeReading(challenge, [phone, weekdays], logs, '2026-11-17');
    expect(reading.days.slice(0, 2).map((d) => d.state)).toEqual(['full', 'off']);
    expect(reading.habits.map((h) => h.today)).toEqual([false, null]);
  });

  it('stops at the last day once it is over, and has not begun before its first', () => {
    expect(challengeReading(challenge, [phone], [], '2026-11-25')).toMatchObject({ day: 5, fullDays: 0 });
    const before = challengeReading(challenge, [phone], [], '2026-11-15');
    expect(before.day).toBe(0);
    expect(before.days.every((d) => d.state === 'future')).toBe(true);
    expect(before.habits[0]).toMatchObject({ kept: 0, scheduled: 0, today: null });
  });
});

describe('challengeSummary', () => {
  /** @param {string} id */
  const habit = (id) => ({
    id,
    label: id,
    type: /** @type {const} */ ('check'),
    periods: [{ from: '2026-09-01', to: null, days: [1, 2, 3, 4, 5, 6, 7], target: null }],
  });
  /** @param {string} date @param {object} [over] @returns {import('@/lib/domain/types.js').DailyLog} */
  const log = (date, over = {}) =>
    /** @type {any} */ ({ date, habits: {}, skips: {}, meals: [], measurements: [], notes: [], mood: null, energy: null, time: null, ...over });
  const challenge = experiment({ from: '2026-11-16', to: '2026-11-20' });
  const logs = [
    log('2026-10-16', { mood: 1 }), // 31 days before: outside
    log('2026-10-17', { mood: 2 }), // 30 days before: the first inside
    log('2026-11-15', { mood: 3, energy: 2 }),
    log('2026-11-16', { mood: 4, habits: { habit_phone: true } }),
    log('2026-11-17', { mood: 5, skips: { habit_phone: 'forgotten' } }),
    log('2026-11-18', { skips: { habit_phone: 'paused' } }),
    // the 19th: nothing said
    log('2026-11-20', { habits: { habit_phone: true } }),
    log('2026-11-21', { mood: 1, habits: { habit_phone: true } }), // after its last day
  ];

  it('reads each habit over its days, a silent day apart from a reason and a paused day out', () => {
    expect(challengeSummary(challenge, [habit('habit_phone')], logs, '2026-11-25')?.habits).toEqual([
      {
        id: 'habit_phone', label: 'habit_phone', kept: 2, scheduled: 4, paused: 1,
        missed: { forgotten: 1, 'too-heavy': 0, 'on-purpose': 0, unrecorded: 1 },
      },
    ]);
  });

  it('sets mood and energy beside the 30 days before, each with the days it rests on, unknown when none', () => {
    const summary = challengeSummary(challenge, [habit('habit_phone')], logs, '2026-11-25');
    expect(summary?.mood).toEqual({ during: { days: 2, mean: 4.5 }, before: { days: 2, mean: 2.5 } });
    expect(summary?.energy).toEqual({ during: { days: null, mean: null }, before: { days: 1, mean: 2 } });
  });

  it('stops at today while it runs, at the day it was closed, and says nothing before it starts', () => {
    const phone = [habit('habit_phone')];
    expect(challengeSummary(challenge, phone, logs, '2026-11-17')?.habits[0]).toMatchObject({ kept: 1, scheduled: 2 });
    expect(challengeSummary({ ...challenge, closedOn: '2026-11-17', verdict: 'drop' }, phone, logs, '2026-11-25')?.habits[0])
      .toMatchObject({ kept: 1, scheduled: 2 });
    expect(challengeSummary(challenge, phone, logs, '2026-11-15')).toBeNull();
  });
});
