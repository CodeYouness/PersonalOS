import { describe, expect, it } from 'vitest';

import { dayKeyRange, toDayKey } from '@/lib/domain/dates.js';
import {
  commitmentGroups,
  daysOverdue,
  displayBand,
  dueToday,
  isOverdue,
  promisedDay,
  personGroups,
  sortByUrgency,
  ticketAge,
} from '@/lib/domain/derive/tasks.js';

/**
 * @param {Partial<import('@/lib/domain/types.js').Task>} overrides
 * @returns {any}
 */
function task(overrides) {
  return {
    id: 'task_x', title: 't', note: '', band: 'today', bandSetOn: '2026-01-05',
    temperature: 'warm', tags: [], position: 0, completedAt: null,
    createdAt: '2026-01-05T00:00:00.000Z', updatedAt: '2026-01-05T00:00:00.000Z',
    source: 'user', ...overrides,
  };
}

describe('overdue is derived, never stored', () => {
  it('is late when a "today" task outlives the day it was chosen for', () => {
    expect(isOverdue(task({ band: 'today', bandSetOn: '2026-01-02' }), '2026-01-05')).toBe(true);
    expect(isOverdue(task({ band: 'today', bandSetOn: '2026-01-05' }), '2026-01-05')).toBe(false);
  });

  it('is never late once completed', () => {
    const done = task({ bandSetOn: '2026-01-02', completedAt: '2026-01-03T10:00:00.000Z' });
    expect(isOverdue(done, '2026-01-05')).toBe(false);
  });

  it('leaves the other bands alone', () => {
    // A "week" task has not promised a day, so nothing about it is broken
    // until you move it.
    expect(isOverdue(task({ band: 'week', bandSetOn: '2025-01-01' }), '2026-01-05')).toBe(false);
    expect(isOverdue(task({ band: 'later', bandSetOn: '2025-01-01' }), '2026-01-05')).toBe(false);
  });

  it('shows an overdue column without the data ever saying so', () => {
    expect(displayBand(task({ bandSetOn: '2026-01-02' }), '2026-01-05')).toBe('overdue');
    expect(displayBand(task({ bandSetOn: '2026-01-05' }), '2026-01-05')).toBe('today');
  });

  it('counts how many days late', () => {
    expect(daysOverdue(task({ bandSetOn: '2026-01-02' }), '2026-01-05', dayKeyRange)).toBe(3);
    expect(daysOverdue(task({ bandSetOn: '2026-01-05' }), '2026-01-05', dayKeyRange)).toBe(0);
  });
});

describe('a task promised for a day ahead (ADR 0073)', () => {
  const TODAY = '2026-01-05';
  const tomorrow = task({ id: 'task_tomorrow', band: 'today', bandSetOn: '2026-01-06' });

  it('is the day a "today" task was chosen for, while that day is still ahead', () => {
    expect(promisedDay(tomorrow, TODAY)).toBe('2026-01-06');
    expect(promisedDay(task({ band: 'today', bandSetOn: TODAY }), TODAY)).toBeNull();
    expect(promisedDay(task({ band: 'today', bandSetOn: '2026-01-02' }), TODAY)).toBeNull();
    // Only `today` promises a day: a `week` task's clock is not one.
    expect(promisedDay(task({ band: 'week', bandSetOn: '2026-01-06' }), TODAY)).toBeNull();
    expect(promisedDay({ ...tomorrow, completedAt: '2026-01-05T10:00:00.000Z' }, TODAY)).toBeNull();
  });

  it('is not due today and not late, until its day comes', () => {
    expect(isOverdue(tomorrow, TODAY)).toBe(false);
    expect(dueToday([tomorrow], TODAY)).toEqual([]);
    expect(dueToday([tomorrow], '2026-01-06')).toEqual([tomorrow]);
    expect(isOverdue(tomorrow, '2026-01-07')).toBe(true);
  });

  it('waits in the week column when its day is within a week, and in later beyond', () => {
    expect(displayBand(tomorrow, TODAY)).toBe('week');
    expect(displayBand(task({ bandSetOn: '2026-01-11' }), TODAY)).toBe('week');
    expect(displayBand(task({ bandSetOn: '2026-01-12' }), TODAY)).toBe('later');
    expect(displayBand(tomorrow, '2026-01-06')).toBe('today');
    expect(commitmentGroups([tomorrow], TODAY).week).toEqual([tomorrow]);
    expect(commitmentGroups([tomorrow], TODAY).today).toEqual([]);
  });
});

describe('ordering', () => {
  it('sorts by band, then temperature, then the position you dragged', () => {
    const sorted = sortByUrgency(
      [
        task({ id: 'task_a', band: 'later', bandSetOn: '2026-01-05', temperature: 'hot' }),
        task({ id: 'task_b', band: 'today', bandSetOn: '2026-01-05', temperature: 'cold', position: 0 }),
        task({ id: 'task_c', band: 'today', bandSetOn: '2026-01-05', temperature: 'hot', position: 1 }),
        task({ id: 'task_d', band: 'today', bandSetOn: '2026-01-01', temperature: 'cold' }),
      ],
      '2026-01-05'
    );

    // Overdue first even though it is the coldest: the band wins.
    expect(sorted.map((entry) => entry.id)).toEqual(['task_d', 'task_c', 'task_b', 'task_a']);
  });

  it('gives the morning only what is actually due', () => {
    const due = dueToday(
      [
        task({ id: 'task_a', band: 'week', bandSetOn: '2026-01-05' }),
        task({ id: 'task_b', band: 'today', bandSetOn: '2026-01-05' }),
        task({ id: 'task_c', band: 'today', bandSetOn: '2026-01-01' }),
        task({ id: 'task_d', band: 'today', bandSetOn: '2026-01-05', completedAt: 'x' }),
      ],
      '2026-01-05'
    );

    expect(due.map((entry) => entry.id)).toEqual(['task_c', 'task_b']);
  });
});

describe('Commitments (ADR 0074)', () => {
  it('puts every open task in its display column, most urgent first', () => {
    const columns = commitmentGroups(
      [
        task({ id: 'task_stale', band: 'today', bandSetOn: '2026-01-02' }),
        task({ id: 'task_cold', band: 'today', bandSetOn: '2026-01-05', temperature: 'cold' }),
        task({ id: 'task_hot', band: 'today', bandSetOn: '2026-01-05', temperature: 'hot' }),
        task({ id: 'task_week', band: 'week' }),
        task({ id: 'task_done', band: 'later', completedAt: '2026-01-04T10:00:00.000Z' }),
      ],
      '2026-01-05'
    );

    /** @param {{ id: string }[]} tasks */
    const ids = (tasks) => tasks.map((entry) => entry.id);
    expect(ids(columns.overdue)).toEqual(['task_stale']);
    expect(ids(columns.today)).toEqual(['task_hot', 'task_cold']);
    expect(ids(columns.week)).toEqual(['task_week']);
    expect(ids(columns.later)).toEqual([]);
  });

  it('ages a ticket in whole days since the day it was created', () => {
    /** @param {Date} instant */
    const inRome = (instant) => toDayKey(instant, 'Europe/Rome');

    expect(ticketAge(task({ createdAt: '2026-01-01T10:00:00.000Z' }), '2026-01-05', inRome)).toBe(4);
    expect(ticketAge(task({ createdAt: '2026-01-05T10:00:00.000Z' }), '2026-01-05', inRome)).toBe(0);
    // 23:30 UTC on the 4th is already the 5th in Rome: created today, not yesterday.
    expect(ticketAge(task({ createdAt: '2026-01-04T23:30:00.000Z' }), '2026-01-05', inRome)).toBe(0);
  });

  it('never gives a negative age to a task stamped after today', () => {
    /** @param {Date} instant */
    const inRome = (instant) => toDayKey(instant, 'Europe/Rome');
    expect(ticketAge(task({ createdAt: '2026-01-07T10:00:00.000Z' }), '2026-01-05', inRome)).toBe(0);
  });
});

describe('By person', () => {
  const tasks = [
    task({ id: 'task_tom_week', band: 'week' }),
    task({ id: 'task_marta_hot', band: 'today', bandSetOn: '2026-01-05', temperature: 'hot' }),
    // The most urgent task of all is owed to no one -- and No one still comes last.
    task({ id: 'task_nobody', band: 'today', bandSetOn: '2025-12-01', temperature: 'hot' }),
    task({ id: 'task_marta_later', band: 'later' }),
    task({ id: 'task_tom_stale', band: 'today', bandSetOn: '2026-01-01' }),
    task({ id: 'task_ann_done', band: 'today', completedAt: '2026-01-04T10:00:00.000Z' }),
  ];
  /** @type {Record<string, string>} */
  const owedTo = {
    task_tom_week: 'person_tom',
    task_tom_stale: 'person_tom',
    task_marta_hot: 'person_marta',
    task_marta_later: 'person_marta',
    task_ann_done: 'person_ann',
  };
  /** @param {string} id */
  const personOf = (id) => owedTo[id] ?? null;

  it('groups open tasks by person, whoever waits hardest first, no one last', () => {
    const groups = personGroups(tasks, personOf, '2026-01-05');

    expect(groups.map((group) => group.personId)).toEqual(['person_tom', 'person_marta', null]);
    expect(groups[0].tasks.map((entry) => entry.id)).toEqual(['task_tom_stale', 'task_tom_week']);
    expect(groups[1].tasks.map((entry) => entry.id)).toEqual(['task_marta_hot', 'task_marta_later']);
    expect(groups[2].tasks.map((entry) => entry.id)).toEqual(['task_nobody']);
  });

  it('leaves out a person whose tasks are all completed, and an empty No one', () => {
    const groups = personGroups(
      tasks.filter((entry) => entry.id !== 'task_nobody'),
      personOf,
      '2026-01-05'
    );
    expect(groups.map((group) => group.personId)).toEqual(['person_tom', 'person_marta']);
  });
});
