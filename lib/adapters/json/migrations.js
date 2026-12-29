/**
 * Schema migrations for the JSON document.
 *
 * Rules that make these safe to run against a file holding somebody's life:
 *
 * - Idempotent. Running a migration twice must be indistinguishable from
 *   running it once. Every step keys off `schemaVersion`, never off "does
 *   this field look old".
 * - Additive where possible. A migration adds and rewrites; it does not drop
 *   information it cannot reconstruct.
 * - The caller writes a backup first, at `migrationBackupPath`. See file.js
 *   -- the migration itself is a pure function so it can be tested without
 *   touching a disk.
 *
 * A new version brings data/seed.json up with it, by hand: the seed is
 * hand-formatted, and writing it back through JSON.stringify reflows every
 * line of it.
 */

import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';

import { limits } from '../../../personalos.config.js';
import { toDayKey } from '../../domain/dates.js';

/** The version this build of the code writes and expects. */
export const CURRENT_SCHEMA_VERSION = 33;

/**
 * @param {any} state
 * @returns {number}
 */
export function schemaVersionOf(state) {
  return typeof state?.schemaVersion === 'number' ? state.schemaVersion : 1;
}

/**
 * Where the copy kept before a migration goes: `<file>.v<N>.backup`, or
 * `<file>.v<N>-<id>.backup` when that one is already there. A document put
 * back from a backup is migrated from the same version a second time, and
 * the copy from the first time is never written over.
 *
 * @param {string} file the data file
 * @param {number} version the schema version of the document being migrated
 * @returns {string}
 */
export function migrationBackupPath(file, version) {
  const plain = file + '.v' + String(version) + '.backup';
  return existsSync(plain) ? file + '.v' + String(version) + '-' + randomUUID() + '.backup' : plain;
}

/**
 * @param {any} state
 * @returns {boolean}
 */
export function needsMigration(state) {
  return schemaVersionOf(state) < CURRENT_SCHEMA_VERSION;
}

/**
 * A document from a schema version this code has never heard of is not an
 * old document to migrate -- migrate() only knows how to move forward, never
 * back. Refusing it beats guessing at a shape that has not been written yet.
 *
 * @param {any} state
 * @param {string} source
 * @returns {void}
 */
export function assertKnownVersion(state, source) {
  const version = schemaVersionOf(state);
  if (version > CURRENT_SCHEMA_VERSION) {
    throw new Error(
      source + ' is at schema version ' + String(version) +
        ', newer than this code understands (' + String(CURRENT_SCHEMA_VERSION) +
        '). Refusing to guess at what changed.'
    );
  }
}

/**
 * Brings a document up to CURRENT_SCHEMA_VERSION. Pure: returns a new object
 * and never mutates the input.
 *
 * @param {any} state
 * @returns {any}
 */
export function migrate(state) {
  let migrated = structuredClone(state);
  if (schemaVersionOf(migrated) < 2) migrated = toVersion2(migrated);
  if (schemaVersionOf(migrated) < 3) migrated = toVersion3(migrated);
  if (schemaVersionOf(migrated) < 4) migrated = toVersion4(migrated);
  if (schemaVersionOf(migrated) < 5) migrated = toVersion5(migrated);
  if (schemaVersionOf(migrated) < 6) migrated = toVersion6(migrated);
  if (schemaVersionOf(migrated) < 7) migrated = toVersion7(migrated);
  if (schemaVersionOf(migrated) < 8) migrated = toVersion8(migrated);
  if (schemaVersionOf(migrated) < 9) migrated = toVersion9(migrated);
  if (schemaVersionOf(migrated) < 10) migrated = toVersion10(migrated);
  if (schemaVersionOf(migrated) < 11) migrated = toVersion11(migrated);
  if (schemaVersionOf(migrated) < 12) migrated = toVersion12(migrated);
  if (schemaVersionOf(migrated) < 13) migrated = toVersion13(migrated);
  if (schemaVersionOf(migrated) < 14) migrated = toVersion14(migrated);
  if (schemaVersionOf(migrated) < 15) migrated = toVersion15(migrated);
  if (schemaVersionOf(migrated) < 16) migrated = toVersion16(migrated);
  if (schemaVersionOf(migrated) < 17) migrated = toVersion17(migrated);
  if (schemaVersionOf(migrated) < 18) migrated = toVersion18(migrated);
  if (schemaVersionOf(migrated) < 19) migrated = toVersion19(migrated);
  if (schemaVersionOf(migrated) < 20) migrated = toVersion20(migrated);
  if (schemaVersionOf(migrated) < 21) migrated = toVersion21(migrated);
  if (schemaVersionOf(migrated) < 22) migrated = toVersion22(migrated);
  if (schemaVersionOf(migrated) < 23) migrated = toVersion23(migrated);
  if (schemaVersionOf(migrated) < 24) migrated = toVersion24(migrated);
  if (schemaVersionOf(migrated) < 25) migrated = toVersion25(migrated);
  if (schemaVersionOf(migrated) < 26) migrated = toVersion26(migrated);
  if (schemaVersionOf(migrated) < 27) migrated = toVersion27(migrated);
  if (schemaVersionOf(migrated) < 28) migrated = toVersion28(migrated);
  if (schemaVersionOf(migrated) < 29) migrated = toVersion29(migrated);
  if (schemaVersionOf(migrated) < 30) migrated = toVersion30(migrated);
  if (schemaVersionOf(migrated) < 31) migrated = toVersion31(migrated);
  if (schemaVersionOf(migrated) < 32) migrated = toVersion32(migrated);
  if (schemaVersionOf(migrated) < 33) migrated = toVersion33(migrated);
  return migrated;
}

/**
 * v2 -> v3: introduces `appointments`, empty. Nothing else changes -- there
 * is no v2 data an appointment could ever have come from.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion3(state) {
  return {
    ...state,
    schemaVersion: 3,
    appointments: state.appointments ?? [],
  };
}

/**
 * v3 -> v4: gives every appointment the two-zone split ADR 0014 needs --
 * `note` (yours) and `confirmed` (false only when a sync stopped seeing an
 * appointment it once wrote but kept for a note or link you added). No v3
 * appointment could have either field, so every one defaults the same way.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion4(state) {
  return {
    ...state,
    schemaVersion: 4,
    appointments: (state.appointments ?? []).map((/** @type {any} */ appointment) => ({
      note: '',
      confirmed: true,
      ...appointment,
    })),
  };
}

/**
 * v4 -> v5: replaces a habit's `archived` boolean with `periods` (ADR 0015)
 * -- ordered, half-open day-key ranges over which it counts. Archiving used
 * to just flip a flag and stop counting the habit from today; a period is
 * what keeps that from rewriting the days it really was done.
 *
 * Each habit gets one period, opening on the day its earliest tick appears
 * in `dailyLogs`, or today if it was never recorded; closed at today if the
 * habit was archived, open otherwise.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion5(state) {
  const today = dayKeyOf(new Date().toISOString());
  const firstRecordedDay = firstRecordedDayByHabit(state.dailyLogs ?? {});

  return {
    ...state,
    schemaVersion: 5,
    profile: {
      ...state.profile,
      habits: (state.profile?.habits ?? []).map((/** @type {any} */ habit) => {
        const { archived, ...rest } = habit;
        return {
          ...rest,
          periods: [{ from: firstRecordedDay(habit.id) ?? today, to: archived ? today : null }],
        };
      }),
    },
  };
}

/**
 * v5 -> v6: a meal becomes a record a capture can produce (ADR 0019), so it
 * gets the `createdAt`/`updatedAt` pair the capture log's Undo and Refile
 * compare. Nobody knows when an existing meal was written, so both are the
 * moment the migration runs -- equal, which reads as "never touched". Every
 * other field is left exactly as it was.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion6(state) {
  const at = new Date().toISOString();
  /** @type {Record<string, any>} */
  const dailyLogs = {};
  for (const [day, log] of Object.entries(state.dailyLogs ?? {})) {
    dailyLogs[day] = {
      ...log,
      meals: (log.meals ?? []).map((/** @type {any} */ meal) => ({ createdAt: at, updatedAt: at, ...meal })),
    };
  }
  return { ...state, schemaVersion: 6, dailyLogs };
}

/**
 * v6 -> v7: a measurement becomes a record a capture can produce (ADR 0020),
 * so it gets the same `createdAt`/`updatedAt` pair v6 gave meals, for the
 * same reason and with the same value: the moment the migration runs.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion7(state) {
  const at = new Date().toISOString();
  /** @type {Record<string, any>} */
  const dailyLogs = {};
  for (const [day, log] of Object.entries(state.dailyLogs ?? {})) {
    dailyLogs[day] = {
      ...log,
      measurements: (log.measurements ?? []).map((/** @type {any} */ m) => ({ createdAt: at, updatedAt: at, ...m })),
    };
  }
  return { ...state, schemaVersion: 7, dailyLogs };
}

/**
 * v7 -> v8: a goal gets `horizonSetOn` (ADR 0021), the day its horizon was
 * chosen, so its age can be counted from a re-promise. No v7 goal ever had
 * its horizon changed through a screen, so the day it was made is the day
 * its horizon was set -- resolved in the user's timezone, unlike v2's
 * `dayKeyOf`: this is the same day key the live code would have written.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion8(state) {
  return {
    ...state,
    schemaVersion: 8,
    goals: (state.goals ?? []).map((/** @type {any} */ goal) => ({
      horizonSetOn: toDayKey(new Date(goal.createdAt)),
      ...goal,
    })),
  };
}

/**
 * v8 -> v9: the sign of an observation becomes meaningful (#120). Net worth
 * used to take the absolute value of every observation, so a liability was
 * written either way. From now on a liability is the positive amount owed
 * and a negative one is refused, so every negative liability observation is
 * turned positive -- the same debt, written the one way. Cash, investment and
 * asset observations keep their sign: a negative one is an overdraft.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion9(state) {
  const liabilities = new Set(
    (state.accounts ?? [])
      .filter((/** @type {any} */ account) => account.kind === 'liability')
      .map((/** @type {any} */ account) => account.id)
  );
  return {
    ...state,
    schemaVersion: 9,
    observations: (state.observations ?? []).map((/** @type {any} */ observation) =>
      liabilities.has(observation.accountId) && observation.amount < 0
        ? { ...observation, amount: -observation.amount }
        : observation
    ),
  };
}

/**
 * v9 -> v10: an account's `archived` flag becomes `archivedOn`, the day it
 * was archived (#115). Net worth's history counts an archived account on
 * every day before that one -- closing a loan must not raise last year's
 * net worth -- and a flag cannot say which days those are. Nobody knows when
 * an existing archived account was closed, so it is today, the day this
 * runs, resolved in the user's timezone like v8; an open one is null.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion10(state) {
  const todayKey = toDayKey(new Date());
  return {
    ...state,
    schemaVersion: 10,
    accounts: (state.accounts ?? []).map((/** @type {any} */ account) => {
      const { archived, ...rest } = account;
      return { ...rest, archivedOn: archived === true ? todayKey : null };
    }),
  };
}

/**
 * v10 -> v11: an account is valued one of two ways (#116) -- by balance, or
 * by units through its trades and prices -- and `trades` and `prices` are
 * introduced, empty. Every existing account was valued by its balances, so
 * that is what it is.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion11(state) {
  return {
    ...state,
    schemaVersion: 11,
    accounts: (state.accounts ?? []).map((/** @type {any} */ account) => ({ valuation: 'balance', ...account })),
    trades: state.trades ?? [],
    prices: state.prices ?? [],
  };
}

/**
 * v11 -> v12: a transaction's amount becomes signed from its account's side
 * and `kind` goes (ADR 0023). `income` is `+amount`, `expense` is `-amount`,
 * and a `transfer` is `-amount` -- money that left its account -- with its
 * counter account kept, which is now the one thing that makes it a transfer.
 * A transfer's category is cleared: transfers were excluded from every total,
 * so it never counted under one. A counter account on anything else is
 * cleared, or it would turn income or spending into a transfer; and a
 * transfer with no counter account -- the old re-import could write one --
 * becomes not counted, so it stays out of the totals it was out of. Every
 * other transaction gets `notCounted: false`, and every one no `tags`.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion12(state) {
  return {
    ...state,
    schemaVersion: 12,
    transactions: (state.transactions ?? []).map((/** @type {any} */ transaction) => {
      const { kind, ...rest } = transaction;
      const transfer = kind === 'transfer';
      return {
        ...rest,
        amount: kind === 'income' || transaction.amount === 0 ? transaction.amount : -transaction.amount,
        counterAccountId: transfer ? transaction.counterAccountId : null,
        categoryId: transfer ? null : transaction.categoryId,
        notCounted: transfer && transaction.counterAccountId === null,
        tags: [],
      };
    }),
  };
}

/**
 * v12 -> v13: categories get two levels and a fixed-cost flag (#136). Every
 * existing category was a top-level one, so it keeps its kind with no parent,
 * and none was flagged a fixed cost. A transaction's category must now exist
 * (ADR 0023): one filed on a category deleted before that rule is
 * uncategorised, the Uncategorised line being where unfiled money shows.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion13(state) {
  const ids = new Set((state.profile?.financeCategories ?? []).map((/** @type {any} */ category) => category.id));
  return {
    ...state,
    schemaVersion: 13,
    transactions: (state.transactions ?? []).map((/** @type {any} */ transaction) =>
      transaction.categoryId === null || ids.has(transaction.categoryId) ? transaction : { ...transaction, categoryId: null }
    ),
    profile: {
      ...state.profile,
      financeCategories: (state.profile?.financeCategories ?? []).map((/** @type {any} */ category) => ({
        parentId: null,
        fixedCost: false,
        ...category,
      })),
    },
  };
}

/**
 * v13 -> v14: the profile gets "tracked since" (ADR 0025), not set: the
 * history keeps starting at the first balance or trade until you set it.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion14(state) {
  return {
    ...state,
    schemaVersion: 14,
    profile: { financeTrackedSince: null, ...state.profile },
  };
}

/**
 * v14 -> v15: the profile gets a default account (ADR 0026), not set: a
 * finance sentence that names no account stays a capture until you choose
 * one.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion15(state) {
  return {
    ...state,
    schemaVersion: 15,
    profile: { defaultAccountId: null, ...state.profile },
  };
}

/**
 * v15 -> v16: a habit's period carries its weekdays and its target (ADR
 * 0029), and the habit's own target goes. Every period gets all seven days
 * -- nothing has been a day off until now -- and the habit's current target,
 * the only one known: an earlier target was overwritten and cannot be
 * recovered. So every number computed before is the same after.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion16(state) {
  return {
    ...state,
    schemaVersion: 16,
    profile: {
      ...state.profile,
      habits: (state.profile?.habits ?? []).map((/** @type {any} */ habit) => {
        const { target, ...rest } = habit;
        return {
          ...rest,
          periods: (habit.periods ?? []).map((/** @type {any} */ period) => ({
            ...period,
            days: [1, 2, 3, 4, 5, 6, 7],
            target: target ?? null,
          })),
        };
      }),
    },
  };
}

/**
 * v16 -> v17: a trade can come from a source, so it carries an `origin`
 * (ADR 0031). Every trade so far was typed by hand: null.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion17(state) {
  return {
    ...state,
    schemaVersion: 17,
    trades: (state.trades ?? []).map((/** @type {any} */ trade) => ({ ...trade, origin: trade.origin ?? null })),
  };
}

/**
 * v17 -> v18: a capture is dated when it was said (ADR 0033). Every capture
 * made so far was written the moment it was said, so `saidAt` is its
 * `createdAt` and nothing already filed moves.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion18(state) {
  return {
    ...state,
    schemaVersion: 18,
    captures: (state.captures ?? []).map((/** @type {any} */ capture) => ({
      ...capture,
      saidAt: capture.saidAt ?? capture.createdAt,
    })),
  };
}

/**
 * v18 -> v19: a journal entry keeps when it was said (ADR 0033, ticket #230).
 * Every entry so far was written the moment it was said, so `saidAt` is its
 * `createdAt`; its `date` (which may be an earlier day on purpose) is untouched.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion19(state) {
  return {
    ...state,
    schemaVersion: 19,
    journal: (state.journal ?? []).map((/** @type {any} */ entry) => ({
      ...entry,
      saidAt: entry.saidAt ?? entry.createdAt,
    })),
  };
}

/**
 * v19 -> v20: introduces `reviews`, empty (ADR 0034). Nothing else changes:
 * there is no earlier data a review could have come from.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion20(state) {
  return { ...state, schemaVersion: 20, reviews: state.reviews ?? [] };
}

/**
 * v20 -> v21: the day's single rating becomes its mood (ADR 0037), and energy
 * is read beside it. A stored `rating` -- a number or null -- is renamed to
 * `mood` and the old key goes, so no log carries both. A log that never had a
 * rating gets no `mood` key, and no log gets an `energy` key: an absent field
 * reads as unset (null), exactly as an absent rating did under ADR 0035.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion21(state) {
  /** @type {Record<string, any>} */
  const dailyLogs = {};
  for (const [day, log] of Object.entries(state.dailyLogs ?? {})) {
    if (!('rating' in log)) {
      dailyLogs[day] = log;
      continue;
    }
    const { rating, ...rest } = log;
    dailyLogs[day] = { ...rest, mood: rest.mood ?? rating ?? null };
  }
  return { ...state, schemaVersion: 21, dailyLogs };
}

/**
 * v21 -> v22: introduces `actions`, empty (ADR 0037, docs/domain.md
 * "Action"). Nothing else changes: no action was made before the registry
 * existed, and a capture filed before it has no receipt to rebuild.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion22(state) {
  return { ...state, schemaVersion: 22, actions: state.actions ?? [] };
}

/**
 * v22 -> v23: Study is part of Projects (ADR 0039). In every day's declared
 * time, the `study` minutes are added to `projects` and the `study` key goes,
 * so no day holds an area that is no longer one. A day declared with study
 * alone stays declared, with its minutes under projects; a day declared with
 * nothing, or never declared, is untouched.
 *
 * The sum is capped at the most one area takes in a day
 * (`limits.timeAreaMaxMinutes`), which the store would refuse past: with
 * half-hour steps and a whole day per area it is reached only by a day that
 * declared more than 24 hours across the two, and that day keeps 24.
 *
 * The action records are history and are not rewritten: a kept `time.set` on
 * `study` says what was said then, and its undo is refused as changed since
 * (lib/actions/definitions/time.js). Habits are not touched either: a habit
 * counted from an area (ADR 0039) is a new field, absent for "ticked by hand".
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion23(state) {
  /** @type {Record<string, any>} */
  const dailyLogs = {};
  for (const [day, log] of Object.entries(state.dailyLogs ?? {})) {
    const time = log?.time;
    if (typeof time !== 'object' || time === null || !Object.hasOwn(time, 'study')) {
      dailyLogs[day] = log;
      continue;
    }
    const { study, ...rest } = time;
    const minutes = (typeof rest.projects === 'number' ? rest.projects : 0) + (typeof study === 'number' ? study : 0);
    dailyLogs[day] = {
      ...log,
      time: minutes > 0 ? { ...rest, projects: Math.min(minutes, limits.timeAreaMaxMinutes) } : rest,
    };
  }
  return { ...state, schemaVersion: 23, dailyLogs };
}

/**
 * v23 -> v24: the profile gets a target savings rate (ADR 0045), not set:
 * every savings rate keeps being shown alone until you set one. A target
 * already there is kept.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion24(state) {
  return {
    ...state,
    schemaVersion: 24,
    profile: { financeSavingsTarget: null, ...state.profile },
  };
}

/**
 * v24 -> v25: every transaction gets `countedOver: null` (ADR 0052) -- it
 * counts in the month of its date, as every one did before, so no month's
 * income or spending changes. A range already there is kept.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion25(state) {
  return {
    ...state,
    schemaVersion: 25,
    transactions: (state.transactions ?? []).map((/** @type {any} */ transaction) => ({ countedOver: null, ...transaction })),
  };
}

/**
 * v25 -> v26: the run log (ADR 0063), empty. No earlier run of a schedule
 * exists to carry over; a `runs` already there is kept.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion26(state) {
  return { ...state, schemaVersion: 26, runs: state.runs ?? [] };
}

/**
 * v26 -> v27: every account gets `taxClass: 'standard'` (ADR 0083) -- the
 * 26% every holding was taxed at before, so no figure changes. A class
 * already there is kept.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion27(state) {
  return {
    ...state,
    schemaVersion: 27,
    accounts: (state.accounts ?? []).map((/** @type {any} */ account) => ({ taxClass: 'standard', ...account })),
  };
}

/**
 * v27 -> v28: introduces `experiments`, empty (ADR 0089). No earlier record
 * could have been an experiment; an `experiments` already there is kept.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion28(state) {
  return { ...state, schemaVersion: 28, experiments: state.experiments ?? [] };
}

/**
 * v28 -> v29: introduces `commitments`, empty (ADR 0090). No earlier record
 * was an if-then commitment; a `commitments` already there is kept.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion29(state) {
  return { ...state, schemaVersion: 29, commitments: state.commitments ?? [] };
}

/**
 * v29 -> v30: introduces `insights`, empty (ADR 0091): the items of the
 * weekly reading you keep or discard. No reading ran before; an `insights`
 * already there is kept.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion30(state) {
  return { ...state, schemaVersion: 30, insights: state.insights ?? [] };
}

/**
 * v30 -> v31: introduces `wellbeing`, empty (ADR 0092): the monthly WHO-5.
 * No month was answered before; a `wellbeing` already there is kept.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion31(state) {
  return { ...state, schemaVersion: 31, wellbeing: state.wellbeing ?? [] };
}

/**
 * v31 -> v32: introduces `voiceNotes`, empty (ADR 0093): no voice note was
 * kept before; a `voiceNotes` already there is kept.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion32(state) {
  return { ...state, schemaVersion: 32, voiceNotes: state.voiceNotes ?? [] };
}

/**
 * v32 -> v33: introduces `readingSessions`, empty (ADR 0110): no reading was
 * imported before; a `readingSessions` already there is kept.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion33(state) {
  return { ...state, schemaVersion: 33, readingSessions: state.readingSessions ?? [] };
}

/**
 * @param {Record<string, any>} dailyLogs
 * @returns {(habitId: string) => string | null}
 */
function firstRecordedDayByHabit(dailyLogs) {
  const days = Object.keys(dailyLogs).sort();
  return (habitId) => days.find((day) => Object.hasOwn(dailyLogs[day]?.habits ?? {}, habitId)) ?? null;
}

/**
 * v1 -> v2, the Foundation v2 shape.
 *
 * What changes and why:
 *
 * - Relations move out of entities and into a `links` collection. The only
 *   v1 relation was task.personId, which becomes task --involves--> person.
 * - Tasks gain `bandSetOn`, and the band `overdue` disappears. A task stored
 *   as overdue was a derived value written into canonical data; it becomes
 *   `today` with a bandSetOn in the past, which derives back to overdue.
 * - Memory entries gain a type, a confidence and a validity window.
 * - Goals stop being two fixed lists and become a collection with a horizon
 *   label -- a label, never an expiry.
 * - `activity` becomes `events`, with a day key so a timeline can be queried.
 * - Journal and the finance collections are introduced empty.
 *
 * @param {any} state
 * @returns {any}
 */
function toVersion2(state) {
  const at = new Date().toISOString();
  /** @type {any[]} */
  const links = [];
  let linkCounter = 0;

  /** @param {string} from @param {string} to @param {string} rel */
  const link = (from, to, rel) => {
    linkCounter += 1;
    links.push({
      id: 'link_m2_' + linkCounter,
      from,
      to,
      rel,
      confidence: null,
      createdAt: at,
      source: 'derived',
    });
  };

  const tasks = (state.tasks ?? []).map((/** @type {any} */ task) => {
    if (typeof task.personId === 'string' && task.personId !== '') {
      link(task.id, task.personId, 'involves');
    }
    const wasOverdue = task.band === 'overdue';
    const { personId, ...rest } = task;
    return {
      ...rest,
      band: wasOverdue ? 'today' : task.band,
      // A task that was stored as overdue keeps being overdue, because its
      // band was set on a day that has passed. Nothing is invented: the
      // creation day is the most honest date available.
      bandSetOn: wasOverdue ? dayKeyOf(task.createdAt) : dayKeyOf(at),
      updatedAt: task.updatedAt ?? at,
      source: task.source ?? 'seed',
    };
  });

  const captures = (state.captures ?? []).map((/** @type {any} */ capture) => {
    if (typeof capture.targetId === 'string' && capture.targetId !== '') {
      link(capture.id, capture.targetId, 'about');
    }
    const { targetId, source: origin, ...rest } = capture;
    return {
      ...rest,
      // v1 stored the arrival channel in a field called `source`; v2 calls
      // that `origin` and reserves `source` for who created the record.
      origin: typeof origin === 'string' ? origin : 'bar',
      updatedAt: capture.updatedAt ?? at,
      source: 'capture',
    };
  });

  const memory = (state.memory ?? []).map((/** @type {any} */ entry) => ({
    id: entry.id,
    type: 'fact',
    content: entry.text ?? entry.content ?? '',
    confidence: 1,
    tags: [],
    validFrom: null,
    validUntil: null,
    embedding: null,
    createdAt: entry.createdAt ?? at,
    updatedAt: entry.updatedAt ?? at,
    source: entry.source === 'capture' ? 'capture' : 'seed',
  }));

  /** @type {any[]} */
  const goals = [];
  let goalCounter = 0;
  for (const horizon of ['week', 'month']) {
    for (const goal of state.goals?.[horizon] ?? []) {
      goalCounter += 1;
      goals.push({
        id: goal.id ?? 'goal_m2_' + goalCounter,
        name: goal.name,
        kind: 'objective',
        horizon,
        done: goal.done === true,
        progress: goal.progress ?? null,
        targetDate: null,
        createdAt: at,
        updatedAt: at,
        source: 'seed',
      });
    }
  }

  const events = (state.activity ?? []).map((/** @type {any} */ entry) => ({
    id: entry.id,
    type: EVENT_TYPE_FROM_V1[entry.action] ?? 'task.created',
    at: entry.at ?? at,
    date: dayKeyOf(entry.at ?? at),
    subject: typeof entry.subjectId === 'string' && entry.subjectId !== ''
      ? entry.subjectId
      : null,
    payload: entry.detail ? { detail: entry.detail } : {},
    source: 'seed',
  }));

  const { activity, ...withoutActivity } = state;

  return {
    ...withoutActivity,
    schemaVersion: 2,
    profile: {
      baseCurrency: 'EUR',
      financeCategories: [],
      ...state.profile,
      habits: (state.profile?.habits ?? []).map((/** @type {any} */ habit) => ({
        archived: false,
        ...habit,
      })),
    },
    tasks,
    people: (state.people ?? []).map((/** @type {any} */ person) => ({
      ...person,
      updatedAt: person.updatedAt ?? at,
      source: person.source ?? 'seed',
    })),
    goals,
    links,
    captures,
    memory,
    journal: state.journal ?? [],
    events,
    dailyLogs: state.dailyLogs ?? {},
    accounts: state.accounts ?? [],
    observations: state.observations ?? [],
    transactions: state.transactions ?? [],
    snapshots: state.snapshots ?? [],
    syncStates: state.syncStates ?? [],
  };
}

/**
 * v1 action strings to the v2 closed vocabulary.
 *
 * @type {Record<string, string>}
 */
const EVENT_TYPE_FROM_V1 = Object.freeze({
  'capture.filed': 'capture.filed',
  'task.completed': 'task.completed',
  'task.created': 'task.created',
});

/**
 * The day part of an ISO instant. Deliberately not the timezone-aware
 * function from lib/domain/dates.js: a migration must produce the same result
 * whatever machine it runs on, and these are historic records whose exact day
 * boundary nobody can recover anyway.
 *
 * @param {string} instant
 * @returns {string}
 */
function dayKeyOf(instant) {
  // eslint-disable-next-line no-restricted-syntax -- machine-independent on purpose; see above.
  return String(instant).slice(0, 10);
}
