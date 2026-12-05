/**
 * Where an experiment stands (ADR 0089): derived from its days, the day a
 * review closed it and today, never stored.
 */

import { describe, expect, it } from 'vitest';

import {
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
