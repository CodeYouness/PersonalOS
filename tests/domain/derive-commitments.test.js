/**
 * When an if-then commitment comes back (ADR 0090): its goal open and
 * slipped -- past its horizon's period or its target date -- and the
 * commitment not dropped. Derived, never stored.
 */

import { describe, expect, it } from 'vitest';

import { commitmentsDue, goalSlip } from '@/lib/domain/derive/commitments.js';

const TODAY = '2026-11-18';

/** @returns {any} */
function goal(/** @type {any} */ over = {}) {
  return {
    id: 'goal_a',
    name: 'Ship the course',
    kind: 'objective',
    horizon: 'week',
    horizonSetOn: TODAY,
    targetDate: null,
    progress: null,
    done: false,
    ...over,
  };
}

/** @returns {any} */
function commitment(/** @type {any} */ over = {}) {
  return {
    id: 'commitment_a',
    when: 'I miss a session',
    action: 'I book Saturday',
    droppedOn: null,
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-01T10:00:00.000Z',
    source: 'user',
    ...over,
  };
}

describe('goalSlip', () => {
  it('reads the period past its horizon and a passed target date', () => {
    expect(goalSlip(goal(), TODAY)).toEqual({ slipped: null, targetPassed: false });
    expect(goalSlip(goal({ horizonSetOn: '2026-11-04' }), TODAY)).toEqual({ slipped: 3, targetPassed: false });
    expect(goalSlip(goal({ horizon: 'open', targetDate: '2026-11-17' }), TODAY)).toEqual({ slipped: null, targetPassed: true });
  });
});

describe('commitmentsDue', () => {
  it('brings back a commitment when its goal slipped, and not before', () => {
    const pairs = [{ commitment: commitment(), goalId: 'goal_a' }];
    expect(commitmentsDue(pairs, [goal()], TODAY)).toEqual([]);
    expect(commitmentsDue(pairs, [goal({ horizonSetOn: '2026-11-11' })], TODAY)).toMatchObject([
      { commitment: { id: 'commitment_a' }, goal: { id: 'goal_a' }, slipped: 2, targetPassed: false },
    ]);
  });

  it('leaves out a dropped one, a done goal and a goal that is gone', () => {
    const slipped = goal({ horizonSetOn: '2026-11-11' });
    expect(commitmentsDue([{ commitment: commitment({ droppedOn: '2026-11-12' }), goalId: 'goal_a' }], [slipped], TODAY)).toEqual([]);
    expect(commitmentsDue([{ commitment: commitment(), goalId: 'goal_a' }], [{ ...slipped, done: true }], TODAY)).toEqual([]);
    expect(commitmentsDue([{ commitment: commitment(), goalId: 'goal_b' }], [slipped], TODAY)).toEqual([]);
  });

  it('puts the goal that slipped longest first, then the oldest commitment', () => {
    const goals = [goal({ id: 'goal_a', horizonSetOn: '2026-11-11' }), goal({ id: 'goal_b', horizonSetOn: '2026-11-04' })];
    const pairs = [
      { commitment: commitment({ id: 'commitment_late', createdAt: '2026-11-03T00:00:00.000Z' }), goalId: 'goal_a' },
      { commitment: commitment({ id: 'commitment_early' }), goalId: 'goal_a' },
      { commitment: commitment({ id: 'commitment_b' }), goalId: 'goal_b' },
    ];
    expect(commitmentsDue(pairs, goals, TODAY).map((due) => due.commitment.id)).toEqual([
      'commitment_b',
      'commitment_early',
      'commitment_late',
    ]);
  });
});
