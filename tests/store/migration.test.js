/**
 * The v1 -> v2 migration.
 *
 * These run against a hand-written v1 document rather than the real file,
 * because a migration is a pure function and testing it should not need a
 * disk. The properties asserted here are the ones that make it safe to run
 * against somebody's life: idempotent, lossless where it matters, and honest
 * about what it cannot reconstruct.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CURRENT_SCHEMA_VERSION, migrate, needsMigration, schemaVersionOf } from '@/lib/adapters/json/migrations.js';
import { setDefaultTimezone } from '@/lib/domain/dates.js';

// v8 resolves a day in the user's timezone, which the server gets from
// lib/config/env.js. Pinned here so the result does not depend on the
// machine's USER_TIMEZONE.
setDefaultTimezone('Europe/Rome');

/** A minimal but representative v1 document. */
function v1Document() {
  return {
    version: 1,
    profile: {
      name: 'Sam Rivers', role: 'Consultant', city: 'Lisbon', focus: 'Ship it',
      habits: [{ id: 'habit_move', label: 'Move', type: 'check', target: null }],
      calorieTarget: 2200,
    },
    tasks: [
      {
        id: 'task_1', title: 'Send the quote', note: '', band: 'today', temperature: 'hot',
        personId: 'person_1', tags: [], position: 0,
        createdAt: '2026-01-04T08:00:00.000Z', completedAt: null,
      },
      {
        id: 'task_2', title: 'Reply about dates', note: '', band: 'overdue', temperature: 'warm',
        personId: null, tags: [], position: 0,
        createdAt: '2026-01-02T09:00:00.000Z', completedAt: null,
      },
    ],
    people: [{ id: 'person_1', name: 'Marta', organization: 'Nordis', kind: 'client', note: '', createdAt: '2025-11-20T10:00:00.000Z' }],
    captures: [
      {
        id: 'capture_1', text: 'send Marta the quote', source: 'bar', destination: 'people',
        targetId: 'task_1', route: 'model', createdAt: '2026-01-04T08:00:00.000Z',
      },
    ],
    memory: [{ id: 'memory_1', text: 'send Marta the quote', source: 'capture', createdAt: '2026-01-04T08:00:00.000Z' }],
    dailyLogs: { '2026-01-05': { date: '2026-01-05', habits: { habit_move: true }, meals: [], measurements: [], notes: [] } },
    goals: {
      week: [{ id: 'goal_1', name: 'Close Nordis', done: false, progress: null }],
      month: [{ id: 'goal_2', name: 'Publish the case study', done: false, progress: null }],
    },
    activity: [{ id: 'activity_1', action: 'capture.filed', subjectId: 'capture_1', detail: 'people', at: '2026-01-04T08:00:00.000Z' }],
  };
}

describe('migration v1 to v2', () => {
  it('recognises what needs migrating', () => {
    expect(schemaVersionOf(v1Document())).toBe(1);
    expect(needsMigration(v1Document())).toBe(true);
    expect(needsMigration(migrate(v1Document()))).toBe(false);
  });

  it('is idempotent', () => {
    // Running it twice must be indistinguishable from running it once,
    // because it will be: every read of an old file calls it.
    const once = migrate(v1Document());
    const twice = migrate(once);
    expect(twice).toEqual(once);
  });

  it('does not mutate the document it was given', () => {
    const original = v1Document();
    migrate(original);
    expect(original.tasks[0].personId).toBe('person_1');
  });

  it('turns the only v1 relation into a link', () => {
    const migrated = migrate(v1Document());
    const involves = migrated.links.filter((/** @type {any} */ link) => link.rel === 'involves');

    expect(involves).toHaveLength(1);
    expect(involves[0].from).toBe('task_1');
    expect(involves[0].to).toBe('person_1');
    expect(migrated.tasks[0].personId).toBeUndefined();
  });

  it('turns a stored overdue back into something derivable', () => {
    // v1 wrote a derived value into canonical data. v2 stores the band you
    // chose and the day you chose it, and lets the calendar do the rest.
    const migrated = migrate(v1Document());
    const late = migrated.tasks.find((/** @type {any} */ task) => task.id === 'task_2');

    expect(late.band).toBe('today');
    expect(late.bandSetOn).toBe('2026-01-02');
    expect(migrated.tasks.every((/** @type {any} */ task) => task.band !== 'overdue')).toBe(true);
  });

  it('separates a capture arrival channel from who created the record', () => {
    const migrated = migrate(v1Document());
    const capture = migrated.captures[0];

    expect(capture.origin).toBe('bar');
    expect(capture.source).toBe('capture');
    expect(capture.targetId).toBeUndefined();
    expect(migrated.links.some((/** @type {any} */ link) => link.rel === 'about' && link.to === 'task_1')).toBe(true);
  });

  it('gives every memory a type and keeps its text', () => {
    const migrated = migrate(v1Document());
    expect(migrated.memory[0].content).toBe('send Marta the quote');
    expect(migrated.memory[0].type).toBe('fact');
    expect(migrated.memory[0].confidence).toBe(1);
  });

  it('flattens the two goal lists, keeping the horizon as a label', () => {
    const migrated = migrate(v1Document());
    expect(migrated.goals).toHaveLength(2);
    expect(migrated.goals.find((/** @type {any} */ goal) => goal.name === 'Close Nordis').horizon).toBe('week');
    expect(migrated.goals.find((/** @type {any} */ goal) => goal.name === 'Publish the case study').horizon).toBe('month');
  });

  it('turns activity into a timeline with day keys', () => {
    const migrated = migrate(v1Document());
    expect(migrated.activity).toBeUndefined();
    expect(migrated.events[0].type).toBe('capture.filed');
    expect(migrated.events[0].date).toBe('2026-01-04');
    expect(migrated.events[0].subject).toBe('capture_1');
  });

  it('introduces the new collections empty rather than absent', () => {
    const migrated = migrate(v1Document());
    for (const collection of ['journal', 'accounts', 'observations', 'transactions', 'snapshots', 'syncStates']) {
      expect(Array.isArray(migrated[collection])).toBe(true);
    }
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(migrated.profile.baseCurrency).toBe('EUR');
    expect(migrated.profile.habits[0].archived).toBeUndefined();
    expect(migrated.profile.habits[0].periods).toMatchObject([{ from: '2026-01-05', to: null }]);
  });

  it('keeps the daily logs untouched', () => {
    const migrated = migrate(v1Document());
    expect(migrated.dailyLogs['2026-01-05'].habits.habit_move).toBe(true);
  });
});

/** A minimal v2 document -- the shape toVersion2 above already produces. */
function v2Document() {
  return {
    schemaVersion: 2,
    profile: { name: 'Sam Rivers', baseCurrency: 'EUR', financeCategories: [], habits: [] },
    tasks: [], people: [], goals: [], links: [], captures: [], memory: [],
    journal: [], events: [], dailyLogs: {}, accounts: [], observations: [],
    transactions: [], snapshots: [], syncStates: [],
  };
}

describe('migration v2 to v3', () => {
  it('introduces appointments empty rather than absent', () => {
    const migrated = migrate(v2Document());

    expect(Array.isArray(migrated.appointments)).toBe(true);
    expect(migrated.appointments).toHaveLength(0);
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('is idempotent', () => {
    const once = migrate(v2Document());
    const twice = migrate(once);
    expect(twice).toEqual(once);
  });

  it('leaves every other collection untouched', () => {
    const withData = { ...v2Document(), tasks: [{ id: 'task_1' }] };
    const migrated = migrate(withData);

    expect(migrated.tasks).toEqual([{ id: 'task_1' }]);
  });
});

/** A minimal v3 document, with one pre-sync appointment shape. */
function v3Document() {
  return {
    ...v2Document(),
    schemaVersion: 3,
    appointments: [
      {
        id: 'appointment_1', title: 'Dentist', date: '2026-09-10', startTime: '15:00',
        endTime: null, calendarLabel: '', origin: null,
        createdAt: '2026-09-01T00:00:00.000Z', updatedAt: '2026-09-01T00:00:00.000Z', source: 'seed',
      },
    ],
  };
}

describe('migration v3 to v4', () => {
  it('gives every existing appointment an empty note and confirmed: true', () => {
    const migrated = migrate(v3Document());
    const appointment = migrated.appointments[0];

    expect(appointment.note).toBe('');
    expect(appointment.confirmed).toBe(true);
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('is idempotent', () => {
    const once = migrate(v3Document());
    const twice = migrate(once);
    expect(twice).toEqual(once);
  });

  it('leaves the appointment fields the source already owns untouched', () => {
    const migrated = migrate(v3Document());
    const appointment = migrated.appointments[0];

    expect(appointment.title).toBe('Dentist');
    expect(appointment.date).toBe('2026-09-10');
    expect(appointment.startTime).toBe('15:00');
  });
});

/** A minimal v4 document: three habits exercising each period-opening case. */
function v4Document() {
  return {
    ...v3Document(),
    schemaVersion: 4,
    dailyLogs: {
      '2026-01-04': { date: '2026-01-04', habits: { habit_move: true }, meals: [], measurements: [], notes: [] },
      '2026-01-05': { date: '2026-01-05', habits: { habit_move: true, habit_water: 5 }, meals: [], measurements: [], notes: [] },
    },
    profile: {
      ...v3Document().profile,
      habits: [
        { id: 'habit_move', label: 'Move', type: 'check', target: null, archived: false },
        { id: 'habit_water', label: 'Water', type: 'counter', target: 8, archived: true },
        { id: 'habit_new', label: 'New', type: 'check', target: null, archived: false },
      ],
    },
  };
}

describe('migration v4 to v5', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-15T12:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives an active habit one open period from its first recorded day', () => {
    const migrated = migrate(v4Document());
    const move = migrated.profile.habits.find((/** @type {any} */ habit) => habit.id === 'habit_move');

    expect(move.periods).toMatchObject([{ from: '2026-01-04', to: null }]);
    expect(move.archived).toBeUndefined();
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('closes an archived habit\'s period at today, not at its first recorded day', () => {
    const migrated = migrate(v4Document());
    const water = migrated.profile.habits.find((/** @type {any} */ habit) => habit.id === 'habit_water');

    expect(water.periods).toMatchObject([{ from: '2026-01-05', to: '2026-09-15' }]);
  });

  it('opens a never-recorded habit\'s period today', () => {
    const migrated = migrate(v4Document());
    const fresh = migrated.profile.habits.find((/** @type {any} */ habit) => habit.id === 'habit_new');

    expect(fresh.periods).toMatchObject([{ from: '2026-09-15', to: null }]);
  });

  it('is idempotent', () => {
    const once = migrate(v4Document());
    const twice = migrate(once);
    expect(twice).toEqual(once);
  });
});

/** A minimal v5 document: two days of meals in the pre-v6 shape. */
function v5Document() {
  return {
    ...v4Document(),
    schemaVersion: 5,
    profile: { ...v4Document().profile, habits: [] },
    dailyLogs: {
      '2026-01-04': {
        date: '2026-01-04', habits: {}, measurements: [], notes: [],
        meals: [{ id: 'meal_1', time: '09:00', name: 'Eggs and toast', calories: 420, protein: 24, carbs: 34, fat: 20, estimated: false }],
      },
      '2026-01-05': {
        date: '2026-01-05', habits: {}, measurements: [], notes: [],
        meals: [
          { id: 'meal_2', time: '08:30', name: 'Porridge', calories: 380, protein: 12, carbs: 62, fat: 9, estimated: true },
          { id: 'meal_3', time: '13:15', name: 'Chicken and rice', calories: 640, protein: 48, carbs: 78, fat: 11, estimated: true },
        ],
      },
    },
  };
}

describe('migration v5 to v6', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-24T12:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives every meal createdAt = updatedAt = when the migration ran', () => {
    const migrated = migrate(v5Document());
    const meals = Object.values(migrated.dailyLogs).flatMap((/** @type {any} */ log) => log.meals);

    expect(meals).toHaveLength(3);
    for (const meal of meals) {
      expect(meal.createdAt).toBe('2026-09-24T12:00:00.000Z');
      expect(meal.updatedAt).toBe('2026-09-24T12:00:00.000Z');
    }
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('changes nothing else about a meal', () => {
    const migrated = migrate(v5Document());
    const { createdAt, updatedAt, ...rest } = migrated.dailyLogs['2026-01-04'].meals[0];

    expect(rest).toEqual({ id: 'meal_1', time: '09:00', name: 'Eggs and toast', calories: 420, protein: 24, carbs: 34, fat: 20, estimated: false });
  });

  it('is idempotent', () => {
    const once = migrate(v5Document());
    vi.setSystemTime(new Date('2026-09-25T12:00:00.000Z'));
    const twice = migrate(once);
    expect(twice).toEqual(once);
  });
});

/** A minimal v6 document: one day with two weights in the pre-v7 shape. */
function v6Document() {
  return {
    ...v5Document(),
    schemaVersion: 6,
    dailyLogs: {
      '2026-01-05': {
        date: '2026-01-05', habits: {}, meals: [], notes: [],
        measurements: [
          { id: 'measurement_1', metric: 'weight', value: 74.6, unit: 'kg', recordedAt: '2026-01-05T07:05:00.000Z' },
          { id: 'measurement_2', metric: 'weight', value: 74.4, unit: 'kg', recordedAt: '2026-01-05T21:00:00.000Z' },
        ],
      },
    },
  };
}

describe('migration v6 to v7', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-04T12:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives every measurement createdAt = updatedAt = when the migration ran', () => {
    const migrated = migrate(v6Document());
    const measurements = migrated.dailyLogs['2026-01-05'].measurements;

    expect(measurements).toHaveLength(2);
    for (const measurement of measurements) {
      expect(measurement.createdAt).toBe('2026-10-04T12:00:00.000Z');
      expect(measurement.updatedAt).toBe('2026-10-04T12:00:00.000Z');
    }
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('changes nothing else about a measurement', () => {
    const migrated = migrate(v6Document());
    const { createdAt, updatedAt, ...rest } = migrated.dailyLogs['2026-01-05'].measurements[0];

    expect(rest).toEqual({ id: 'measurement_1', metric: 'weight', value: 74.6, unit: 'kg', recordedAt: '2026-01-05T07:05:00.000Z' });
  });

  it('is idempotent', () => {
    const once = migrate(v6Document());
    vi.setSystemTime(new Date('2026-10-05T12:00:00.000Z'));
    const twice = migrate(once);
    expect(twice).toEqual(once);
  });
});

/** A minimal v7 document: three goals in the pre-v8 shape. */
function v7Document() {
  /** @param {string} id @param {string} createdAt */
  const goal = (id, createdAt) => ({
    id, name: 'Goal ' + id, kind: 'objective', horizon: 'week', done: false, progress: null,
    targetDate: null, createdAt, updatedAt: createdAt, source: 'user',
  });
  return {
    ...v6Document(),
    schemaVersion: 7,
    goals: [
      goal('goal_1', '2026-01-02T09:00:00.000Z'),
      // Late in the UTC evening: already the next day in Rome (UTC+1 in winter).
      goal('goal_2', '2026-01-04T23:30:00.000Z'),
    ],
  };
}

describe('migration v7 to v8', () => {
  it('backfills horizonSetOn from createdAt, on the local day', () => {
    const migrated = migrate(v7Document());

    expect(migrated.goals.map((/** @type {any} */ goal) => goal.horizonSetOn)).toEqual(['2026-01-02', '2026-01-05']);
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('changes nothing else about a goal', () => {
    const migrated = migrate(v7Document());
    const { horizonSetOn, ...rest } = migrated.goals[0];

    expect(rest).toEqual(v7Document().goals[0]);
  });

  it('is idempotent', () => {
    const once = migrate(v7Document());
    expect(migrate(once)).toEqual(once);
  });
});

/** A minimal v8 document: a liability recorded the old way, negative. */
function v8Document() {
  /** @param {string} id @param {string} accountId @param {number} amount */
  const observation = (id, accountId, amount) => ({
    id, accountId, kind: 'balance', amount, currency: 'EUR', date: '2026-01-05',
    observedAt: '2026-01-05T06:00:00.000Z', origin: null,
    createdAt: '2026-01-05T06:00:00.000Z', updatedAt: '2026-01-05T06:00:00.000Z', source: 'user',
  });
  /** @param {string} id @param {string} kind */
  const account = (id, kind) => ({
    id, name: id, kind, currency: 'EUR', origin: null, archived: false,
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', source: 'user',
  });
  return {
    ...v7Document(),
    schemaVersion: 8,
    accounts: [account('account_current', 'cash'), account('account_loan', 'liability')],
    observations: [
      observation('observation_overdraft', 'account_current', -50000),
      observation('observation_loan_old', 'account_loan', -715000),
      observation('observation_loan_new', 'account_loan', 700000),
    ],
  };
}

describe('migration v8 to v9', () => {
  it('turns a negative liability observation into the positive amount owed', () => {
    const migrated = migrate(v8Document());

    const loan = migrated.observations.filter((/** @type {any} */ o) => o.accountId === 'account_loan');
    expect(loan.map((/** @type {any} */ o) => o.amount)).toEqual([715000, 700000]);
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('leaves an overdraft negative and every other row unchanged', () => {
    const before = v8Document();
    const migrated = migrate(before);

    expect(migrated.observations[0]).toEqual(before.observations[0]);
    expect(migrated.observations[2]).toEqual(before.observations[2]);
    const { amount, ...rest } = migrated.observations[1];
    const { amount: _old, ...restBefore } = before.observations[1];
    expect(rest).toEqual(restBefore);
    expect(migrated.accounts.map((/** @type {any} */ a) => [a.id, a.kind])).toEqual(
      before.accounts.map((a) => [a.id, a.kind])
    );
  });

  it('is idempotent', () => {
    const once = migrate(v8Document());
    expect(migrate(once)).toEqual(once);
  });
});

/** A minimal v9 document: one open account and one archived the old way. */
function v9Document() {
  const v8 = v8Document();
  return {
    ...v8,
    schemaVersion: 9,
    accounts: [v8.accounts[0], { ...v8.accounts[1], archived: true }],
  };
}

describe('migration v9 to v10', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // 23:30 UTC: already the next day in Rome.
    vi.setSystemTime(new Date('2026-04-01T23:30:00.000Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('turns archived into the day it was archived on, today for an archived one', () => {
    const migrated = migrate(v9Document());

    expect(migrated.accounts.map((/** @type {any} */ a) => a.archivedOn)).toEqual([null, '2026-04-02']);
    expect(migrated.accounts.every((/** @type {any} */ a) => !('archived' in a))).toBe(true);
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('changes nothing else about an account, and no other row', () => {
    const before = v9Document();
    const migrated = migrate(before);
    // taxClass is v27's (ADR 0083), not this migration's.
    const { archivedOn, valuation, taxClass, ...rest } = migrated.accounts[0];
    const { archived, ...restBefore } = before.accounts[0];

    expect(rest).toEqual(restBefore);
    expect(migrated.observations).toEqual(before.observations);
  });

  it('is idempotent', () => {
    const once = migrate(v9Document());
    expect(migrate(once)).toEqual(once);
  });
});

/** A minimal v10 document: accounts with no valuation, no trades or prices. */
function v10Document() {
  const v9 = v9Document();
  return {
    ...v9,
    schemaVersion: 10,
    accounts: v9.accounts.map(({ archived, ...account }) => ({ ...account, archivedOn: null })),
  };
}

describe('migration v10 to v11', () => {
  it('values every existing account by balance', () => {
    const migrated = migrate(v10Document());

    expect(migrated.accounts.map((/** @type {any} */ a) => a.valuation)).toEqual(['balance', 'balance']);
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('introduces trades and prices empty rather than absent', () => {
    const migrated = migrate(v10Document());

    expect(migrated.trades).toEqual([]);
    expect(migrated.prices).toEqual([]);
  });

  it('changes nothing else', () => {
    const before = v10Document();
    const migrated = migrate(before);

    expect(migrated.accounts.map((/** @type {any} */ { valuation, taxClass, ...rest }) => rest)).toEqual(before.accounts);
    expect(migrated.observations).toEqual(before.observations);
  });

  it('is idempotent', () => {
    const once = migrate(v10Document());
    expect(migrate(once)).toEqual(once);
  });
});

/** A minimal v11 document: transactions with a positive amount and a kind. */
function v11Document() {
  const tx = (/** @type {any} */ o) => ({
    currency: 'EUR', description: '', accountId: 'account_current', counterAccountId: null,
    categoryId: null, note: '', origin: null, createdAt: '2026-01-05T06:00:00.000Z',
    updatedAt: '2026-01-05T06:00:00.000Z', source: 'user', ...o,
  });
  const v10 = migrate(v10Document());
  return {
    ...v10,
    schemaVersion: 11,
    profile: {
      ...v10.profile,
      financeCategories: [
        { id: 'cat_rent', name: 'Rent', kind: 'expense', archived: false },
        { id: 'cat_consulting', name: 'Consulting', kind: 'income', archived: false },
      ],
    },
    transactions: [
      tx({ id: 'transaction_1', date: '2026-01-02', amount: 250000, kind: 'income', categoryId: 'cat_consulting' }),
      tx({ id: 'transaction_2', date: '2026-01-03', amount: 95000, kind: 'expense', categoryId: 'cat_rent', note: 'January' }),
      // A counter account on spending: the old patch allowed it, and it meant nothing.
      tx({ id: 'transaction_3', date: '2026-02-04', amount: 6250, kind: 'expense', counterAccountId: 'account_savings' }),
      tx({
        id: 'transaction_4', date: '2026-01-04', amount: 100000, kind: 'transfer',
        counterAccountId: 'account_savings', categoryId: 'cat_rent',
      }),
      // A transfer with one end: the old re-import could write one.
      tx({ id: 'transaction_5', date: '2026-01-06', amount: 30000, kind: 'transfer' }),
    ],
  };
}

/**
 * Income and spending per month, read the way each schema means it: v11 by
 * `kind`, v12 by the sign.
 *
 * @param {any[]} transactions
 * @param {(t: any) => number} signed
 */
function monthlyTotals(transactions, signed) {
  /** @type {Record<string, { income: number, spending: number }>} */
  const months = {};
  for (const t of transactions) {
    if (t.kind === 'transfer' || (t.kind === undefined && (t.counterAccountId !== null || t.notCounted))) continue;
    const month = (months[t.date.slice(0, 7)] ??= { income: 0, spending: 0 });
    const amount = signed(t);
    if (amount > 0) month.income += amount;
    else month.spending -= amount;
  }
  return months;
}

describe('migration v11 to v12', () => {
  it('signs every amount from its account\'s side and drops kind', () => {
    const migrated = migrate(v11Document());

    expect(migrated.transactions.map((/** @type {any} */ t) => t.amount)).toEqual([250000, -95000, -6250, -100000, -30000]);
    expect(migrated.transactions.every((/** @type {any} */ t) => !('kind' in t))).toBe(true);
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('keeps a transfer\'s counter account and clears the category it never counted under', () => {
    const transfer = migrate(v11Document()).transactions[3];

    expect(transfer.counterAccountId).toBe('account_savings');
    expect(transfer.categoryId).toBeNull();
  });

  it('keeps income and spending what they were, even with a stray counter account', () => {
    expect(migrate(v11Document()).transactions[2].counterAccountId).toBeNull();
  });

  it('gives every transaction notCounted false and no tags', () => {
    const migrated = migrate(v11Document());

    expect(migrated.transactions.slice(0, 4).map((/** @type {any} */ t) => [t.notCounted, t.tags])).toEqual([
      [false, []], [false, []], [false, []], [false, []],
    ]);
  });

  it('keeps a transfer with no counter account out of the totals, as not counted', () => {
    expect(migrate(v11Document()).transactions[4]).toMatchObject({ counterAccountId: null, notCounted: true });
  });

  it('keeps every month\'s income and spending', () => {
    const before = v11Document();
    const migrated = migrate(before);

    expect(monthlyTotals(migrated.transactions, (t) => t.amount)).toEqual(
      monthlyTotals(before.transactions, (t) => (t.kind === 'income' ? t.amount : -t.amount))
    );
    expect(monthlyTotals(migrated.transactions, (t) => t.amount)).toEqual({
      '2026-01': { income: 250000, spending: 95000 },
      '2026-02': { income: 0, spending: 6250 },
    });
  });

  it('changes nothing else about a transaction', () => {
    const before = v11Document();
    // countedOver is v25's (ADR 0052), not this migration's.
    const { amount, notCounted, tags, countedOver, ...rest } = migrate(before).transactions[1];
    const { amount: a, kind, ...restBefore } = before.transactions[1];

    expect(rest).toEqual(restBefore);
  });

  it('is idempotent', () => {
    const once = migrate(v11Document());
    expect(migrate(once)).toEqual(once);
  });
});

/** A minimal v12 document: one level of categories, no fixed cost. */
function v12Document() {
  const v12 = migrate(v11Document());
  return {
    ...v12,
    schemaVersion: 12,
    profile: {
      ...v12.profile,
      financeCategories: [
        { id: 'cat_rent', name: 'Rent', kind: 'expense', archived: false },
        { id: 'cat_consulting', name: 'Consulting', kind: 'income', archived: true },
      ],
    },
  };
}

describe('migration v12 to v13', () => {
  it('puts every category at the top level, not a fixed cost, keeping its kind', () => {
    const migrated = migrate(v12Document());

    expect(migrated.profile.financeCategories).toEqual([
      { id: 'cat_rent', name: 'Rent', kind: 'expense', archived: false, parentId: null, fixedCost: false },
      { id: 'cat_consulting', name: 'Consulting', kind: 'income', archived: true, parentId: null, fixedCost: false },
    ]);
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('uncategorises a transaction filed on a category that no longer exists', () => {
    const migrated = migrate(v12Document());

    // v11Document files transaction_1 on cat_consulting, which v12Document keeps.
    expect(migrated.transactions[0].categoryId).toBe('cat_consulting');
    expect(migrate({ ...v12Document(), profile: { ...v12Document().profile, financeCategories: [] } }).transactions[0].categoryId).toBeNull();
  });

  it('changes nothing else', () => {
    const before = v12Document();
    const { profile, schemaVersion, transactions, ...rest } = migrate(before);
    const { profile: profileBefore, schemaVersion: versionBefore, transactions: transactionsBefore, ...restBefore } = before;

    expect(transactions).toEqual(transactionsBefore);
    expect(rest).toEqual(restBefore);
    expect({ ...profile, financeCategories: [] }).toEqual({ ...profileBefore, financeCategories: [] });
  });

  it('is idempotent', () => {
    const once = migrate(v12Document());
    expect(migrate(once)).toEqual(once);
  });
});

describe('migration v13 to v14', () => {
  /** A v13 document: no "tracked since" yet. */
  const v13Document = () => {
    const { financeTrackedSince, ...profile } = migrate(v12Document()).profile;
    return { ...migrate(v12Document()), schemaVersion: 13, profile };
  };

  it('gives the profile a "tracked since" that is not set', () => {
    const migrated = migrate(v13Document());

    expect(migrated.profile.financeTrackedSince).toBeNull();
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('changes nothing else', () => {
    const before = v13Document();
    const { profile, schemaVersion, ...rest } = migrate(before);
    const { profile: profileBefore, schemaVersion: versionBefore, ...restBefore } = before;

    expect(rest).toEqual(restBefore);
    const { financeTrackedSince, ...profileRest } = profile;
    expect(profileRest).toEqual(profileBefore);
  });

  it('is idempotent', () => {
    const once = migrate(v13Document());
    expect(migrate(once)).toEqual(once);
  });
});

describe('migration v14 to v15', () => {
  /** A v14 document: no default account yet. */
  const v14Document = () => {
    const migrated = migrate(v12Document());
    const { defaultAccountId, ...profile } = migrated.profile;
    return { ...migrated, schemaVersion: 14, profile };
  };

  it('gives the profile a default account that is not set', () => {
    const migrated = migrate(v14Document());

    expect(migrated.profile.defaultAccountId).toBeNull();
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('is idempotent', () => {
    const once = migrate(v14Document());
    expect(migrate(once)).toEqual(once);
  });
});

describe('migration v15 to v16', () => {
  /** A v15 document: a habit's target is its own, and a period is a range only. */
  const v15Document = () => {
    const migrated = migrate(v12Document());
    return {
      ...migrated,
      schemaVersion: 15,
      profile: {
        ...migrated.profile,
        habits: [
          {
            id: 'habit_move', label: 'Move', type: 'check', target: null,
            periods: [{ from: '2026-01-01', to: '2026-02-01' }, { from: '2026-03-01', to: null }],
          },
          { id: 'habit_water', label: 'Water', type: 'counter', target: 8, periods: [{ from: '2026-01-01', to: null }] },
        ],
      },
      dailyLogs: {
        '2026-01-05': { date: '2026-01-05', habits: { habit_move: true, habit_water: 8 }, meals: [], measurements: [], notes: [] },
      },
    };
  };

  it('gives every period all seven days and the habit\'s target, and takes the target off the habit', () => {
    const migrated = migrate(v15Document());

    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(migrated.profile.habits).toEqual([
      {
        id: 'habit_move', label: 'Move', type: 'check',
        periods: [
          { from: '2026-01-01', to: '2026-02-01', days: [1, 2, 3, 4, 5, 6, 7], target: null },
          { from: '2026-03-01', to: null, days: [1, 2, 3, 4, 5, 6, 7], target: null },
        ],
      },
      {
        id: 'habit_water', label: 'Water', type: 'counter',
        periods: [{ from: '2026-01-01', to: null, days: [1, 2, 3, 4, 5, 6, 7], target: 8 }],
      },
    ]);
  });

  it('changes nothing else', () => {
    const before = v15Document();
    const { profile, schemaVersion, ...rest } = migrate(before);
    const { profile: profileBefore, schemaVersion: versionBefore, ...restBefore } = before;

    expect(rest).toEqual(restBefore);
    const { habits, ...profileRest } = profile;
    const { habits: habitsBefore, ...profileRestBefore } = profileBefore;
    expect(profileRest).toEqual(profileRestBefore);
  });

  it('is idempotent', () => {
    const once = migrate(v15Document());
    expect(migrate(once)).toEqual(once);
  });
});

/** A minimal v16 document: trades without an origin. */
function v16Document() {
  const v15 = migrate(v10Document());
  const trade = (/** @type {any} */ o) => ({
    accountId: 'account_etf', direction: 'buy', price: 10000, fee: 0, currency: 'EUR',
    createdAt: '2026-01-05T06:00:00.000Z', updatedAt: '2026-01-05T06:00:00.000Z', source: 'user', ...o,
  });
  return {
    ...v15,
    schemaVersion: 16,
    trades: [
      trade({ id: 'trade_1', date: '2026-01-05', units: 100000000 }),
      trade({ id: 'trade_2', date: '2026-02-05', units: 50000000, direction: 'sell' }),
    ],
  };
}

describe('migration v16 to v17', () => {
  it('gives every existing trade an origin of null', () => {
    const migrated = migrate(v16Document());

    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(migrated.trades.map((/** @type {any} */ t) => t.origin)).toEqual([null, null]);
  });

  it('changes nothing else about a trade', () => {
    const before = v16Document();
    const migrated = migrate(before);

    expect(migrated.trades.map((/** @type {any} */ { origin, ...rest }) => rest)).toEqual(before.trades);
  });

  it('is idempotent', () => {
    const once = migrate(v16Document());
    expect(migrate(once)).toEqual(once);
  });
});

describe('migration v17 to v18', () => {
  /** A v17 document with two captures that have no saidAt. */
  const v17Document = () => {
    const migrated = migrate(v12Document());
    return {
      ...migrated,
      schemaVersion: 17,
      captures: [
        { id: 'capture_a', text: 'call Marta', origin: 'bar', destination: 'task', route: 'rules', createdAt: '2026-03-01T08:00:00.000Z', updatedAt: '2026-03-01T08:00:00.000Z', source: 'capture' },
        { id: 'capture_b', text: 'a meal', origin: 'shortcut', destination: 'nutrition', route: 'model', createdAt: '2026-03-02T19:30:00.000Z', updatedAt: '2026-03-02T19:31:00.000Z', source: 'capture' },
      ],
    };
  };

  it('gives every capture a saidAt equal to its createdAt and changes nothing else', () => {
    const before = v17Document();
    const migrated = migrate(before);

    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(migrated.captures).toEqual(before.captures.map((/** @type {any} */ capture) => ({ ...capture, saidAt: capture.createdAt })));
    expect({ ...migrated, captures: [], schemaVersion: 0 }).toEqual({ ...before, captures: [], schemaVersion: 0 });
  });

  it('keeps a saidAt a capture already has', () => {
    const before = v17Document();
    before.captures[0].saidAt = '2026-02-28T22:00:00.000Z';
    expect(migrate(before).captures[0].saidAt).toBe('2026-02-28T22:00:00.000Z');
  });

  it('is idempotent', () => {
    const once = migrate(v17Document());
    expect(migrate(once)).toEqual(once);
  });
});

describe('migration v18 to v19', () => {
  /** A v18 document with an entry written the next morning about the evening before. */
  const v18Document = () => {
    const migrated = migrate(v12Document());
    return {
      ...migrated,
      schemaVersion: 18,
      journal: [
        { id: 'journal_a', date: '2026-03-01', text: 'evening', tags: [], createdAt: '2026-03-02T07:00:00.000Z', updatedAt: '2026-03-02T07:00:00.000Z', source: 'user' },
      ],
    };
  };

  it('gives every entry a saidAt equal to its createdAt and keeps its date', () => {
    const before = v18Document();
    const migrated = migrate(before);

    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(migrated.journal).toEqual([{ ...before.journal[0], saidAt: '2026-03-02T07:00:00.000Z' }]);
  });

  it('keeps a saidAt an entry already has', () => {
    const before = v18Document();
    before.journal[0].saidAt = '2026-03-01T22:00:00.000Z';
    expect(migrate(before).journal[0].saidAt).toBe('2026-03-01T22:00:00.000Z');
  });

  it('is idempotent', () => {
    const once = migrate(v18Document());
    expect(migrate(once)).toEqual(once);
  });
});

describe('migration v19 to v20', () => {
  /** A v19 document: no reviews collection. */
  const v19Document = () => ({ ...migrate(v12Document()), schemaVersion: 19, reviews: undefined });

  it('adds an empty reviews collection and changes nothing else', () => {
    const before = v19Document();
    const migrated = migrate(before);

    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(migrated.reviews).toEqual([]);
    expect({ ...migrated, reviews: [], schemaVersion: 0 }).toEqual({ ...before, reviews: [], schemaVersion: 0 });
  });

  it('is idempotent', () => {
    const once = migrate(v19Document());
    expect(migrate(once)).toEqual(once);
  });
});

describe('migration v20 to v21', () => {
  /**
   * A v20 document: one day rated, one rated then cleared, one written before
   * the rating existed (no key at all).
   */
  const v20Document = () => ({
    ...migrate(v12Document()),
    schemaVersion: 20,
    dailyLogs: {
      '2026-03-01': { date: '2026-03-01', habits: { habit_move: true }, meals: [], measurements: [], notes: [], rating: 4 },
      '2026-03-02': { date: '2026-03-02', habits: {}, meals: [], measurements: [], notes: [], rating: null },
      '2026-03-03': { date: '2026-03-03', habits: { habit_move: false }, meals: [], measurements: [], notes: [] },
    },
  });

  it('makes every stored rating the day\'s mood and keeps no rating key', () => {
    const before = v20Document();
    const migrated = migrate(before);

    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    const { rating: _four, ...rated } = before.dailyLogs['2026-03-01'];
    const { rating: _cleared, ...cleared } = before.dailyLogs['2026-03-02'];
    expect(migrated.dailyLogs['2026-03-01']).toEqual({ ...rated, mood: 4 });
    expect(migrated.dailyLogs['2026-03-02']).toEqual({ ...cleared, mood: null });
    // A day that never had a rating gets no mood key: absent reads as unset.
    expect(migrated.dailyLogs['2026-03-03']).toEqual(before.dailyLogs['2026-03-03']);
    // Energy is new: nothing is invented for it.
    expect(Object.values(migrated.dailyLogs).some((/** @type {any} */ log) => 'energy' in log)).toBe(false);
    expect({ ...migrated, dailyLogs: {}, schemaVersion: 0 }).toEqual({ ...before, dailyLogs: {}, schemaVersion: 0 });
  });

  it('is idempotent', () => {
    const once = migrate(v20Document());
    expect(migrate(once)).toEqual(once);
  });

  it('does not mutate the document it was given', () => {
    const before = v20Document();
    migrate(before);
    expect(before.dailyLogs['2026-03-01'].rating).toBe(4);
  });
});

describe('migration v21 to v22', () => {
  /** A v21 document: no actions collection. */
  const v21Document = () => {
    const { actions: _none, ...rest } = migrate(v12Document());
    return { ...rest, schemaVersion: 21 };
  };

  it('adds an empty actions collection and changes nothing else', () => {
    const before = v21Document();
    const migrated = migrate(before);

    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(migrated.actions).toEqual([]);
    expect({ ...migrated, actions: [], schemaVersion: 0 }).toEqual({ ...before, actions: [], schemaVersion: 0 });
  });

  it('keeps actions a document already holds', () => {
    const record = { id: 'action_1', name: 'mood.set' };
    expect(migrate({ ...v21Document(), actions: [record] }).actions).toEqual([record]);
  });

  it('is idempotent', () => {
    const once = migrate(v21Document());
    expect(migrate(once)).toEqual(once);
  });

  it('does not mutate the document it was given', () => {
    const before = v21Document();
    migrate(before);
    expect('actions' in before).toBe(false);
  });
});

describe('migration v22 to v23', () => {
  /**
   * A v22 document: days with study and projects, study alone, projects
   * alone, nothing declared, never declared, and one past the cap -- and a
   * kept `time.set` on study, which is history.
   */
  const v22Document = () => ({
    ...migrate(v12Document()),
    schemaVersion: 22,
    dailyLogs: {
      '2026-03-01': { date: '2026-03-01', habits: {}, meals: [], measurements: [], notes: [], time: { work: 240, study: 90, projects: 60 } },
      '2026-03-02': { date: '2026-03-02', habits: {}, meals: [], measurements: [], notes: [], time: { study: 120 } },
      '2026-03-03': { date: '2026-03-03', habits: {}, meals: [], measurements: [], notes: [], time: { projects: 30, training: 60 } },
      '2026-03-04': { date: '2026-03-04', habits: {}, meals: [], measurements: [], notes: [], time: {} },
      '2026-03-05': { date: '2026-03-05', habits: {}, meals: [], measurements: [], notes: [], time: null },
      '2026-03-06': { date: '2026-03-06', habits: {}, meals: [], measurements: [], notes: [] },
      '2026-03-07': { date: '2026-03-07', habits: {}, meals: [], measurements: [], notes: [], time: { study: 900, projects: 900 } },
    },
    actions: [{ id: 'action_1', name: 'time.set', params: { area: 'study', minutes: 90 }, day: '2026-03-01' }],
  });

  it('adds study to projects and removes the study key', () => {
    const migrated = migrate(v22Document());
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(migrated.dailyLogs['2026-03-01'].time).toEqual({ work: 240, projects: 150 });
  });

  it('keeps a day declared with study alone declared, its minutes under projects', () => {
    expect(migrate(v22Document()).dailyLogs['2026-03-02'].time).toEqual({ projects: 120 });
  });

  it('leaves a day without study, declared with nothing, or not declared as it was', () => {
    const before = v22Document();
    const migrated = migrate(before);
    for (const day of ['2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06']) {
      expect(migrated.dailyLogs[day]).toEqual(before.dailyLogs[day]);
    }
  });

  it('caps the sum at the most one area takes in a day', () => {
    expect(migrate(v22Document()).dailyLogs['2026-03-07'].time).toEqual({ projects: 24 * 60 });
  });

  it('keeps the action records as they were said', () => {
    const before = v22Document();
    expect(migrate(before).actions).toEqual(before.actions);
  });

  it('changes nothing else', () => {
    const before = v22Document();
    const migrated = migrate(before);
    expect({ ...migrated, dailyLogs: {}, schemaVersion: 0 }).toEqual({ ...before, dailyLogs: {}, schemaVersion: 0 });
  });

  it('is idempotent', () => {
    const once = migrate(v22Document());
    expect(migrate(once)).toEqual(once);
  });

  it('does not mutate the document it was given', () => {
    const before = v22Document();
    migrate(before);
    expect(before.dailyLogs['2026-03-01'].time).toEqual({ work: 240, study: 90, projects: 60 });
  });
});

describe('migration v23 to v24', () => {
  /** A v23 document: no target savings rate yet. */
  const v23Document = () => {
    const migrated = migrate(v12Document());
    const { financeSavingsTarget, ...profile } = migrated.profile;
    return { ...migrated, schemaVersion: 23, profile };
  };

  it('gives the profile a target savings rate that is not set', () => {
    const migrated = migrate(v23Document());

    expect(migrated.profile.financeSavingsTarget).toBeNull();
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('changes nothing else', () => {
    const before = v23Document();
    const { profile, schemaVersion, ...rest } = migrate(before);
    const { profile: profileBefore, schemaVersion: versionBefore, ...restBefore } = before;

    expect(rest).toEqual(restBefore);
    const { financeSavingsTarget, ...profileRest } = profile;
    expect(profileRest).toEqual(profileBefore);
  });

  it('keeps a target already there', () => {
    const before = v23Document();
    expect(migrate({ ...before, profile: { ...before.profile, financeSavingsTarget: 25 } }).profile.financeSavingsTarget).toBe(25);
  });

  it('is idempotent', () => {
    const once = migrate(v23Document());
    expect(migrate(once)).toEqual(once);
  });
});

describe('migration v24 to v25', () => {
  /** A v24 document: transactions say nothing about the months they are for. */
  const v24Document = () => {
    const migrated = migrate(v12Document());
    return {
      ...migrated,
      schemaVersion: 24,
      transactions: migrated.transactions.map((/** @type {any} */ transaction) => {
        const { countedOver, ...rest } = transaction;
        return rest;
      }),
    };
  };

  it('gives every transaction no range of months, so each counts in the month of its date as before', () => {
    const before = v24Document();
    const migrated = migrate(before);

    expect(before.transactions.length).toBeGreaterThan(0);
    expect(migrated.transactions.every((/** @type {any} */ transaction) => transaction.countedOver === null)).toBe(true);
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('changes nothing else', () => {
    const before = v24Document();
    const migrated = migrate(before);

    expect({ ...migrated, transactions: [], schemaVersion: 0 }).toEqual({ ...before, transactions: [], schemaVersion: 0 });
    expect(migrated.transactions.map((/** @type {any} */ { countedOver, ...rest }) => rest)).toEqual(before.transactions);
  });

  it('keeps a range already there', () => {
    const before = v24Document();
    const [first, ...rest] = before.transactions;
    const kept = migrate({ ...before, transactions: [{ ...first, countedOver: { from: '2026-01', to: '2026-03' } }, ...rest] });

    expect(kept.transactions[0].countedOver).toEqual({ from: '2026-01', to: '2026-03' });
  });

  it('is idempotent', () => {
    const once = migrate(v24Document());
    expect(migrate(once)).toEqual(once);
  });
});

describe('migration v26 to v27', () => {
  /** A v26 document: accounts say nothing about how their gain is taxed. */
  const v26Document = () => {
    const migrated = migrate(v12Document());
    return {
      ...migrated,
      schemaVersion: 26,
      accounts: migrated.accounts.map((/** @type {any} */ account) => {
        const { taxClass, ...rest } = account;
        return rest;
      }),
    };
  };

  it('makes every account standard, the 26% every holding was taxed at before (ADR 0083)', () => {
    const before = v26Document();
    const migrated = migrate(before);

    expect(before.accounts.length).toBeGreaterThan(0);
    expect(migrated.accounts.every((/** @type {any} */ account) => account.taxClass === 'standard')).toBe(true);
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('changes nothing else, and keeps a class already there', () => {
    const before = v26Document();
    const migrated = migrate(before);
    expect({ ...migrated, accounts: [], schemaVersion: 0 }).toEqual({ ...before, accounts: [], schemaVersion: 0 });
    expect(migrated.accounts.map((/** @type {any} */ { taxClass, ...rest }) => rest)).toEqual(before.accounts);

    const [first, ...rest] = before.accounts;
    const kept = migrate({ ...before, accounts: [{ ...first, taxClass: 'government_bonds' }, ...rest] });
    expect(kept.accounts[0].taxClass).toBe('government_bonds');
  });

  it('is idempotent', () => {
    const once = migrate(v26Document());
    expect(migrate(once)).toEqual(once);
  });
});

describe('migration v27 to v28', () => {
  /** A v27 document: there is no experiment yet. */
  const v27Document = () => {
    const { experiments, ...migrated } = migrate(v12Document());
    void experiments;
    return { ...migrated, schemaVersion: 27 };
  };

  it('adds an empty list of experiments (ADR 0089) and changes nothing else', () => {
    const before = v27Document();
    const migrated = migrate(before);

    expect(migrated.experiments).toEqual([]);
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    const { experiments, ...rest } = migrated;
    void experiments;
    expect({ ...rest, schemaVersion: 0 }).toEqual({ ...before, schemaVersion: 0 });
  });

  it('keeps experiments already there, and is idempotent', () => {
    const kept = migrate({ ...v27Document(), experiments: [{ id: 'experiment_1' }] });
    expect(kept.experiments).toEqual([{ id: 'experiment_1' }]);

    const once = migrate(v27Document());
    expect(migrate(once)).toEqual(once);
  });
});

describe('migration v28 to v29', () => {
  /** A v28 document: there is no if-then commitment yet. */
  const v28Document = () => {
    const { commitments, ...migrated } = migrate(v12Document());
    void commitments;
    return { ...migrated, schemaVersion: 28 };
  };

  it('adds an empty list of commitments (ADR 0090) and changes nothing else', () => {
    const before = v28Document();
    const migrated = migrate(before);

    expect(migrated.commitments).toEqual([]);
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    const { commitments, ...rest } = migrated;
    void commitments;
    expect({ ...rest, schemaVersion: 0 }).toEqual({ ...before, schemaVersion: 0 });
  });

  it('keeps commitments already there, and is idempotent', () => {
    expect(migrate({ ...v28Document(), commitments: [{ id: 'commitment_1' }] }).commitments).toEqual([{ id: 'commitment_1' }]);
    const once = migrate(v28Document());
    expect(migrate(once)).toEqual(once);
  });
});

describe('migration v29 to v30', () => {
  /** A v29 document: no reading was ever kept. */
  const v29Document = () => {
    const { insights, ...migrated } = migrate(v12Document());
    void insights;
    return { ...migrated, schemaVersion: 29 };
  };

  it('adds an empty list of insights (ADR 0091) and changes nothing else', () => {
    const before = v29Document();
    const migrated = migrate(before);

    expect(migrated.insights).toEqual([]);
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    const { insights, ...rest } = migrated;
    void insights;
    expect({ ...rest, schemaVersion: 0 }).toEqual({ ...before, schemaVersion: 0 });
  });

  it('keeps insights already there, and is idempotent', () => {
    expect(migrate({ ...v29Document(), insights: [{ id: 'insight_1' }] }).insights).toEqual([{ id: 'insight_1' }]);
    const once = migrate(v29Document());
    expect(migrate(once)).toEqual(once);
  });
});

describe('migration v30 to v31', () => {
  /** A v30 document: no month's wellbeing was ever answered. */
  const v30Document = () => {
    const { wellbeing, ...migrated } = migrate(v12Document());
    void wellbeing;
    return { ...migrated, schemaVersion: 30 };
  };

  it('adds an empty wellbeing list (ADR 0092) and changes nothing else', () => {
    const before = v30Document();
    const migrated = migrate(before);
    expect(migrated.wellbeing).toEqual([]);
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    const { wellbeing, ...rest } = migrated;
    void wellbeing;
    expect({ ...rest, schemaVersion: 0 }).toEqual({ ...before, schemaVersion: 0 });
  });

  it('keeps answers already there, and is idempotent', () => {
    expect(migrate({ ...v30Document(), wellbeing: [{ id: 'wellbeing_1' }] }).wellbeing).toEqual([{ id: 'wellbeing_1' }]);
    const once = migrate(v30Document());
    expect(migrate(once)).toEqual(once);
  });
});

describe('migration v31 to v32', () => {
  /** A v31 document: no voice note was ever kept. */
  const v31Document = () => {
    const { voiceNotes, ...migrated } = migrate(v12Document());
    void voiceNotes;
    return { ...migrated, schemaVersion: 31 };
  };

  it('adds an empty voiceNotes list (ADR 0093) and changes nothing else', () => {
    const before = v31Document();
    const migrated = migrate(before);
    expect(migrated.voiceNotes).toEqual([]);
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    const { voiceNotes, ...rest } = migrated;
    void voiceNotes;
    expect({ ...rest, schemaVersion: 0 }).toEqual({ ...before, schemaVersion: 0 });
  });

  it('keeps notes already there, and is idempotent', () => {
    expect(migrate({ ...v31Document(), voiceNotes: [{ id: 'voice_1' }] }).voiceNotes).toEqual([{ id: 'voice_1' }]);
    const once = migrate(v31Document());
    expect(migrate(once)).toEqual(once);
  });
});

describe('migration v32 to v33', () => {
  /** A v32 document: no reading was ever imported. */
  const v32Document = () => {
    const { readingSessions, ...migrated } = migrate(v12Document());
    void readingSessions;
    return { ...migrated, schemaVersion: 32 };
  };

  it('adds an empty readingSessions list (ADR 0105) and changes nothing else', () => {
    const before = v32Document();
    const migrated = migrate(before);
    expect(migrated.readingSessions).toEqual([]);
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    const { readingSessions, ...rest } = migrated;
    void readingSessions;
    expect({ ...rest, schemaVersion: 0 }).toEqual({ ...before, schemaVersion: 0 });
  });

  it('keeps sessions already there, and is idempotent', () => {
    expect(migrate({ ...v32Document(), readingSessions: [{ id: 'reading_1' }] }).readingSessions).toEqual([{ id: 'reading_1' }]);
    const once = migrate(v32Document());
    expect(migrate(once)).toEqual(once);
  });
});
