/**
 * The local-path storage adapter: one JSON document on your own disk.
 *
 * Every function is named after the domain, never after the file. The fact
 * that a task is a row in an array inside a document is knowledge that stops
 * at this module's edge.
 */

import {
  ACCOUNT_KINDS,
  ACCOUNT_VALUATIONS,
  TAX_CLASSES,
  ACTION_ORIGINS,
  CATEGORY_KINDS,
  CAPTURE_ORIGINS,
  CAPTURE_ROUTES,
  DESTINATIONS,
  EVENT_TYPES,
  FINANCE_CURRENCIES,
  limits,
  GOAL_HORIZONS,
  GOAL_KINDS,
  REVIEW_PERIODS,
  EXPERIMENT_VERDICTS,
  WELLBEING_SCALE,
  VOICE_AUDIO_TYPES,
  RUN_OUTCOMES,
  RUN_STARTERS,
  RUN_SUBJECTS,
  RUN_WRITE_KINDS,
  RUN_ENGINES,
  INSIGHT_KINDS,
  INSIGHT_STATUSES,
  HABIT_TYPES,
  LINK_RELS,
  MEASUREMENT_METRICS,
  MEMORY_TYPES,
  OBSERVATION_KINDS,
  ORIGIN_SOURCE_VALUES,
  SOURCE_KINDS,
  TEMPERATURES,
  TRADE_DIRECTIONS,
  URGENCY_BANDS,
} from '../../../personalos.config.js';
import path from 'node:path';

import { errorMessage } from '../../domain/error-message.js';
import { isSyncedAccount } from '../../domain/origin.js';
import { dayKeyRange, daysBetween, EVERY_WEEKDAY, isDayKey, isMonthKey, monthOf, isTimeOfDay, monthKeyRange, toDayKey, today, weekDayKeys } from '../../domain/dates.js';
import { isDayReading } from '../../domain/day-readings.js';
import { countedFromRefusal, isTimeArea, isTimeMinutes, TIME_AREA_KEYS } from '../../domain/day-time.js';
import { categoryKind, firstDayUnitsGoNegative, isMovableAccount, touchesAccount } from '../../domain/derive/finance.js';
import { pairBrokenBy, pairRefusal } from '../../domain/derive/refunds.js';
import { countedFromArea, habitValueOn, isActiveOn, isComplete, isScheduledOn, justCompleted, takesSkipReason } from '../../domain/derive/habits.js';
import { HABIT_SKIP_REASON_KEYS, isHabitSkipReason } from '../../domain/habit-skip.js';
import { caloriesFromMacros } from '../../domain/derive/nutrition.js';
import { lastDayOf, spansOverlap } from '../../domain/derive/experiments.js';
import { createId } from '../../domain/ids.js';
import { inTurn } from '../../domain/in-turn.js';
import { requireRef, requireRefOfType } from '../../domain/refs.js';
import { SEARCH_KINDS, compareHits, dayOfRecord, matchesTerms, parseQuery, searchableText } from '../../domain/search.js';
import { backupState, backupTo, convertStorage, listBackupFolders, moveDataTo, removeBackupFolders, readSeed, readState, resetState, searchIds, storageKind, updateState, updateStateWithBackup, workingPath } from './backend.js';

/** @returns {string} */
function now() {
  return new Date().toISOString();
}

/**
 * A backup destination: a non-blank, absolute path. A relative one would
 * land wherever the process happens to run.
 *
 * @param {unknown} value
 * @returns {string}
 */
function requireAbsolutePath(value) {
  const destination = requireText(value, 'destination');
  if (!path.isAbsolute(destination)) throw new Error('destination must be an absolute path');
  return destination;
}

/**
 * @param {unknown} value
 * @param {string} field
 * @returns {string}
 */
function requireText(value, field) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(field + ' is required and must be a non-empty string');
  }
  return value.trim();
}

/**
 * A client's own id for a sentence, so a resend is filed once: absent is
 * null, anything else must be non-blank and short.
 *
 * @param {unknown} value
 * @returns {string | null}
 */
function optionalClientId(value) {
  if (value === undefined || value === null) return null;
  const clientId = requireText(value, 'clientId');
  if (clientId.length > limits.clientIdMaxLength) {
    throw new Error('clientId must be at most ' + limits.clientIdMaxLength + ' characters');
  }
  return clientId;
}

/** Where a voice note's audio sits under the voice folder (ADR 0093). */
const VOICE_FILE_SHAPE = /^\d{4}\/\d{4}-\d{2}-\d{2}\/[A-Za-z0-9_-]{1,80}\.[a-z0-9]{2,4}$/;

/**
 * The one definition of "the same capture sent twice": same origin, same
 * clientId. `createCaptureOnce` checks it inside its write; the store's
 * `findCaptureByClientId` answers it for a caller that wants to look first.
 *
 * @param {import('../../domain/types.js').Capture[]} captures
 * @param {string} origin
 * @param {string} clientId
 */
function captureWithClientId(captures, origin, clientId) {
  return captures.find((c) => c.origin === origin && c.clientId === clientId);
}

/**
 * @param {unknown} value
 * @param {string} field
 * @param {readonly string[]} allowed
 * @param {string} [fallback] what a missing value means; without one, a
 *   missing value is refused like any other outside the vocabulary
 * @returns {string}
 */
function requireOneOf(value, field, allowed, fallback) {
  if ((value === undefined || value === null) && fallback !== undefined) return fallback;
  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw new Error(
      field + ' must be one of ' + allowed.join(', ') + ', received ' + JSON.stringify(value)
    );
  }
  return value;
}

/**
 * @param {unknown} value
 * @param {string} field
 * @returns {string}
 */
function requireDayKey(value, field) {
  if (!isDayKey(value)) {
    throw new Error(field + ' must be a YYYY-MM-DD day key, received ' + JSON.stringify(value));
  }
  return /** @type {string} */ (value);
}

/**
 * The day a journal entry is about: today or any day before it, never one
 * after -- nobody writes about a day that has not happened (ADR 0027).
 *
 * @param {unknown} value
 * @returns {string}
 */
function requireJournalDay(value) {
  const dayKey = requireDayKey(value, 'date');
  if (dayKey > today()) throw new Error('date must not be in the future, received ' + JSON.stringify(value));
  return dayKey;
}

/**
 * The ids of the memories drawn from a record: those with a `derived_from`
 * link to it.
 *
 * @param {import('./file.js').PersonalOsState} state
 * @param {string} id
 * @returns {string[]}
 */
function memoriesDrawnFrom(state, id) {
  const memoryIds = new Set(state.memory.map((entry) => entry.id));
  return state.links
    .filter((link) => link.to === id && link.rel === 'derived_from' && memoryIds.has(link.from))
    .map((link) => link.from);
}

/**
 * @param {unknown} value
 * @param {string} field
 * @returns {string}
 */
function requireTimeString(value, field) {
  if (!isTimeOfDay(value)) {
    throw new Error(field + ' must be an HH:MM time, received ' + JSON.stringify(value));
  }
  return /** @type {string} */ (value);
}

/**
 * @param {unknown} value
 * @param {string} field
 * @returns {string | null}
 */
function requireNullableTimeString(value, field) {
  return value === undefined || value === null ? null : requireTimeString(value, field);
}

/**
 * Money is an integer count of minor units. Anything else is rejected here
 * rather than turning into 0.30000000000000004 three screens later.
 *
 * @param {unknown} value
 * @param {string} field
 * @returns {number}
 */
function requireMinorUnits(value, field) {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new Error(
      field + ' must be an integer in minor units (cents), received ' + JSON.stringify(value)
    );
  }
  return value;
}

/**
 * A transaction's amount: signed from its account's side, negative when money
 * left it (ADR 0023). Zero is refused -- a movement of nothing is a typo.
 *
 * @param {unknown} value
 * @returns {number}
 */
function requireSignedAmount(value) {
  const amount = requireMinorUnits(value, 'amount');
  if (amount === 0) throw new Error('amount must not be zero: negative when money left the account, positive when it came in');
  return amount;
}

/**
 * Money is in EUR until exchange rates exist (#111); any other currency is
 * refused. Money that names none is in the first of FINANCE_CURRENCIES.
 *
 * @param {unknown} value
 * @returns {string}
 */
function requireCurrency(value) {
  return requireOneOf(value, 'currency', FINANCE_CURRENCIES, FINANCE_CURRENCIES[0]);
}

/**
 * A count of 10^-8 units in a trade: a positive integer. Never a float, for
 * the same reason money is not -- a fraction of a coin is exact here.
 *
 * @param {unknown} value
 * @returns {number}
 */
function requireUnits(value) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new Error('units must be a positive integer count of 10^-8 units, received ' + JSON.stringify(value));
  }
  return value;
}

/**
 * @param {unknown} value
 * @param {string} field
 * @returns {number}
 */
function requireNonNegativeMinorUnits(value, field) {
  const amount = requireMinorUnits(value, field);
  if (amount < 0) throw new Error(field + ' must not be negative, received ' + JSON.stringify(value));
  return amount;
}

/**
 * Only an investment chooses how it is valued; cash, an asset and a debt are
 * always valued by balance (#116).
 *
 * @param {string} kind
 * @param {string} valuation
 * @returns {void}
 */
function requireValuationForKind(kind, valuation) {
  if (kind !== 'investment' && valuation !== 'balance') {
    throw new Error('only an investment can be valued by units; a ' + kind + ' account is valued by balance');
  }
}

/**
 * Only an investment's gain is taxed by class (ADR 0083): every other kind
 * is `standard`.
 *
 * @param {string} kind
 * @param {string} taxClass
 */
function requireTaxClassForKind(kind, taxClass) {
  if (kind !== 'investment' && taxClass !== 'standard') {
    throw new Error('only an investment has a tax class other than standard; a ' + kind + ' account is standard');
  }
}

/**
 * A synced account (isSyncedAccount: an origin whose source is not the demo
 * seed) holds its source's trades, prices and balances, which are not typed
 * or corrected here (ADR 0031). Only the sync's own store functions write
 * there. The one predicate every refusal and every sync-only writer uses.
 *
 * @param {import('../../domain/types.js').FinanceAccount} account
 * @param {string} what the refused write, for the reason
 * @returns {void}
 */
function requireNotSynced(account, what) {
  if (!isSyncedAccount(account)) return;
  throw new Error(
    account.name + ' is synced from ' + account.origin?.source + ': its trades, prices and balances are the broker\'s and are not corrected here (' + what + ')'
  );
}

/**
 * The sync-only writers: an account that is not synced has no source to
 * write for.
 *
 * @param {import('../../domain/types.js').FinanceAccount} account
 * @param {string} what what only the source writes
 * @returns {void}
 */
function requireSynced(account, what) {
  if (!isSyncedAccount(account)) throw new Error(account.name + ' is not synced: ' + what + ' by hand');
}

/**
 * An origin names a source from the closed vocabulary; null is no origin.
 *
 * @param {unknown} value
 * @returns {import('../../domain/types.js').ExternalOrigin | null}
 */
function requireOrigin(value) {
  if (value === null || value === undefined) return null;
  const origin = requireNullableObject(value, 'origin');
  if (origin === null) return null;
  if (typeof origin.source !== 'string' || !ORIGIN_SOURCE_VALUES.includes(origin.source)) {
    throw new Error('origin.source must be one of ' + ORIGIN_SOURCE_VALUES.join(', ') + ', received ' + JSON.stringify(origin.source));
  }
  if (origin.detail !== undefined && origin.detail !== null) requireOriginDetail(origin.detail);
  return /** @type {any} */ (origin);
}

/** At most this many entries in an origin's detail, each value at most this long. */
const ORIGIN_DETAIL_MAX_KEYS = 20;
const ORIGIN_DETAIL_MAX_CHARS = 2000;

/**
 * An origin's `detail`: what the source said about the record that it has no
 * field for (a statement's own category, merchant, movement type). Flat text
 * only -- a short word for a key, a string for a value -- so nothing a source
 * sends can grow the record into a document of its own.
 *
 * @param {unknown} value
 * @returns {void}
 */
function requireOriginDetail(value) {
  const detail = requireRecord(value, 'origin.detail');
  const entries = Object.entries(detail);
  if (entries.length > ORIGIN_DETAIL_MAX_KEYS) {
    throw new Error('origin.detail holds at most ' + ORIGIN_DETAIL_MAX_KEYS + ' entries, received ' + entries.length);
  }
  for (const [key, text] of entries) {
    if (!/^[A-Za-z]{1,40}$/.test(key)) throw new Error('origin.detail keys are short words, received ' + JSON.stringify(key));
    if (typeof text !== 'string' || text.length > ORIGIN_DETAIL_MAX_CHARS) {
      throw new Error('origin.detail.' + key + ' must be text of at most ' + ORIGIN_DETAIL_MAX_CHARS + ' characters');
    }
  }
}

/**
 * An account has one answer to what it is worth: its balances, or its
 * trades and prices. Recording the other kind is refused.
 *
 * @param {import('../../domain/types.js').FinanceAccount} account
 * @param {'balance' | 'units'} valuation what the record being written needs
 * @returns {void}
 */
function requireValuation(account, valuation) {
  if (account.valuation === valuation) return;
  throw new Error(
    account.valuation === 'units'
      ? 'this account is valued by units: record a trade or a price, not a balance'
      : 'this account is valued by balance: a trade or a price needs an account valued by units'
  );
}

/**
 * Refuses a holding's trades -- as they would stand after a write -- that
 * leave it holding fewer than zero units on any day.
 *
 * @param {import('../../domain/types.js').Trade[]} trades one account's
 * @returns {void}
 */
function requireUnitsNeverNegative(trades) {
  const day = firstDayUnitsGoNegative(trades);
  if (day !== null) throw new Error('this would take the units held below zero on ' + day);
}

/**
 * Whether an account has anything recorded against it -- a balance, a
 * trade, a price, or money moving on either end of a transaction. Its
 * valuation and its kind are fixed from then on, so its history never
 * changes meaning underneath it: the kind decides which way a balance and a
 * movement count (ADR 0024), the valuation whether movements count at all.
 *
 * @param {import('./file.js').PersonalOsState} state
 * @param {string} accountId
 * @returns {boolean}
 */
function hasFinanceData(state, accountId) {
  return (
    [state.observations, state.trades, state.prices].some((rows) => rows.some((row) => row.accountId === accountId)) ||
    state.transactions.some((row) => touchesAccount(row, accountId))
  );
}

/**
 * The sign of an observation is meaningful (docs/domain.md). A cash,
 * investment or asset balance is signed -- an overdraft is negative. A
 * liability is the positive amount owed, so a negative one is a sign typo
 * that would turn a debt into an asset, and is refused.
 *
 * @param {import('../../domain/types.js').FinanceAccount} account
 * @param {number} amount minor units
 * @returns {void}
 */
function requireSignForAccount(account, amount) {
  if (account.kind === 'liability' && amount < 0) {
    throw new Error('a debt is recorded as the positive amount owed, not a negative one');
  }
}

/**
 * Refuses money moving on an account after the day it was archived. The day
 * itself is allowed: closing an account moves its last money out that day.
 *
 * @param {import('../../domain/types.js').FinanceAccount} account
 * @param {string} date day key
 * @returns {void}
 */
function requireOpenOn(account, date) {
  if (account.archivedOn !== null && date > account.archivedOn) {
    throw new Error(account.name + ' was archived on ' + account.archivedOn + '; nothing moves on it on ' + date);
  }
}

/**
 * A transaction as it would stand after a write, checked against the rest of
 * the data (ADR 0023). Every write path -- create, correct, re-import --
 * meets the same rules, because each reads more than one field:
 *
 * - its account, and its counter account when it has one, exist and were
 *   open on its date;
 * - a transfer is between two accounts, never one with itself;
 * - a transfer carries no category: money moved between your own accounts is
 *   neither income nor spending;
 * - a category is one of yours.
 *
 * It checks the whole record, not only the fields a write changes -- unlike
 * updateObservation's sign check -- because each rule reads two fields, and
 * either can be the one that changed.
 *
 * @param {import('./file.js').PersonalOsState} state
 * @param {Pick<import('../../domain/types.js').Transaction, 'date' | 'accountId' | 'counterAccountId' | 'categoryId'>} transaction
 * @returns {void}
 */
function requireValidTransaction(state, transaction) {
  requireOpenOn(requireById(state.accounts, transaction.accountId, 'account'), transaction.date);
  if (transaction.counterAccountId !== null) {
    if (transaction.counterAccountId === transaction.accountId) {
      throw new Error('a transfer from an account to itself moves nothing');
    }
    requireOpenOn(requireById(state.accounts, transaction.counterAccountId, 'counter account'), transaction.date);
    if (transaction.categoryId !== null) {
      throw new Error('a transfer carries no category: money moved between your own accounts is neither income nor spending');
    }
  }
  if (transaction.categoryId !== null) {
    requireById(state.profile.financeCategories, transaction.categoryId, 'category');
  }
}

/**
 * Every pair a movement is one end of still holds once it is written (ADR
 * 0055): an amount, a currency, a date, an account or a counter account
 * that would break one is refused, saying to unpair it first (pairBrokenBy).
 *
 * @param {import('./file.js').PersonalOsState} state
 * @param {import('../../domain/types.js').Transaction} changed the movement as it would stand
 * @returns {void}
 */
function requirePairsHold(state, changed) {
  const refusal = pairBrokenBy(changed, state);
  if (refusal !== null) throw new Error(refusal);
}

/**
 * Whether a category is in use: a transaction is filed on it or on one of
 * its subcategories. Its kind is fixed and it cannot be deleted from then on
 * (#136), so last year's totals never flip and no money points at nothing.
 *
 * @param {import('./file.js').PersonalOsState} state
 * @param {string} categoryId
 * @returns {boolean}
 */
function isCategoryInUse(state, categoryId) {
  const ids = new Set([
    categoryId,
    ...state.profile.financeCategories.filter((row) => row.parentId === categoryId).map((row) => row.id),
  ]);
  return state.transactions.some((row) => row.categoryId !== null && ids.has(row.categoryId));
}

/**
 * The parent a category is filed under: an existing top-level category --
 * there are two levels, never three.
 *
 * @param {import('../../domain/types.js').FinanceCategory[]} categories
 * @param {string} parentId
 * @returns {import('../../domain/types.js').FinanceCategory}
 */
function requireTopLevelParent(categories, parentId) {
  const parent = requireById(categories, parentId, 'category');
  if (parent.parentId !== null) {
    throw new Error('categories have two levels: a subcategory cannot have subcategories of its own');
  }
  // It would vanish from the pickers with its parent, unseen.
  if (parent.archived) throw new Error(parent.name + ' is archived; restore it before filing a subcategory under it');
  return parent;
}

/**
 * The source's zone of an import (ADR 0023): only the fields it owns, and
 * only those the input carries, whatever else it sends.
 *
 * @param {Record<string, unknown>} draft
 * @returns {Record<string, unknown>}
 */
function pickSourceZone(draft) {
  /** @type {Record<string, unknown>} */
  const zone = {};
  for (const key of Object.keys(TRANSACTION_SOURCE_FIELDS)) {
    if (draft[key] !== undefined) zone[key] = draft[key];
  }
  return validatePatch(zone, TRANSACTION_SOURCE_FIELDS);
}

/**
 * The months a movement is counted over (ADR 0052), or null for the month of
 * its date: exactly `{ from, to }`, two month keys, `from` not after `to`,
 * at most `limits.financeCountedOverMaxMonths` months, both included. It may
 * sit on a transfer or a movement not counted, where it changes nothing:
 * they are in no flow, and turning one back keeps what you said.
 *
 * @param {unknown} value
 * @returns {import('../../domain/types.js').CountedOver | null}
 */
function requireCountedOver(value) {
  if (value === null) return null;
  const shape = 'countedOver must be { from, to } with two months as YYYY-MM, or null; received ' + JSON.stringify(value);
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error(shape);
  const range = /** @type {Record<string, unknown>} */ (value);
  const keys = Object.keys(range).sort();
  if (keys.length !== 2 || keys[0] !== 'from' || keys[1] !== 'to' || !isMonthKey(range.from) || !isMonthKey(range.to)) {
    throw new Error(shape);
  }
  const from = /** @type {string} */ (range.from);
  const to = /** @type {string} */ (range.to);
  if (from > to) throw new Error('countedOver starts in ' + from + ', after it ends in ' + to);
  const months = monthKeyRange(from, to).length;
  if (months > limits.financeCountedOverMaxMonths) {
    throw new Error(
      'countedOver spans ' + months + ' months; a movement is counted over at most ' + limits.financeCountedOverMaxMonths + ' months'
    );
  }
  return { from, to };
}

/**
 * A lenient string check: any string is fine, including empty. For a field
 * that must also be non-empty, use requireText.
 *
 * @param {unknown} value
 * @param {string} field
 * @returns {string}
 */
function requireString(value, field) {
  if (typeof value !== 'string') {
    throw new Error(field + ' must be a string, received ' + JSON.stringify(value));
  }
  return value;
}

/**
 * @param {unknown} value
 * @param {string} field
 * @returns {string | null}
 */
function requireNullableString(value, field) {
  return value === null ? null : requireString(value, field);
}

/**
 * An ISO instant -- the shape `now()` writes -- or null for unknown.
 *
 * @param {unknown} value
 * @param {string} field
 * @returns {string | null}
 */
function requireNullableInstant(value, field) {
  if (value === null) return null;
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value)) || !value.includes('T')) {
    throw new Error(field + ' must be an ISO instant or null, received ' + JSON.stringify(value));
  }
  return value;
}

const RUN_FIELDS = Object.freeze([
  'schedule', 'startedBy', 'engine', 'startedAt', 'durationMs', 'outcome', 'reason', 'wrote',
  'model', 'inputTokens', 'outputTokens', 'about', 'messageId',
]);

/**
 * A run as the log keeps it (ADR 0063), every closed vocabulary checked. A
 * field it does not know -- a cost in money, say -- is refused, not dropped:
 * a caller that thinks it stored one should hear that it did not.
 *
 * @param {Record<string, unknown>} draft
 * @returns {import('../../domain/types.js').Run}
 */
function validateRun(draft) {
  for (const key of Object.keys(draft)) {
    if (!RUN_FIELDS.includes(key)) throw new Error('unknown field in run: ' + key);
  }
  const wrote = draft.wrote ?? {};
  if (typeof wrote !== 'object' || wrote === null || Array.isArray(wrote)) {
    throw new Error('wrote must be an object of counts by kind');
  }
  /** @type {Record<string, number>} */
  const counts = {};
  for (const [kind, count] of Object.entries(wrote)) {
    requireOneOf(kind, 'wrote kind', RUN_WRITE_KINDS);
    counts[kind] = /** @type {number} */ (requireNullableCount(count, 'wrote.' + kind));
  }
  const startedAt = requireNullableInstant(draft.startedAt ?? null, 'startedAt');
  if (startedAt === null) throw new Error('startedAt is required');
  return {
    id: createId('run'),
    schedule: requireOneOf(draft.schedule, 'schedule', RUN_SUBJECTS),
    startedBy: /** @type {any} */ (requireOneOf(draft.startedBy, 'startedBy', RUN_STARTERS)),
    engine: /** @type {any} */ (requireOneOf(draft.engine, 'engine', RUN_ENGINES)),
    startedAt,
    durationMs: /** @type {number} */ (requireNullableCount(draft.durationMs, 'durationMs')),
    outcome: /** @type {any} */ (requireOneOf(draft.outcome, 'outcome', RUN_OUTCOMES)),
    reason: draft.reason === undefined ? '' : requireString(draft.reason, 'reason'),
    wrote: counts,
    model: draft.model === undefined ? null : requireNullableString(draft.model, 'model'),
    inputTokens: requireNullableCount(draft.inputTokens ?? null, 'inputTokens'),
    outputTokens: requireNullableCount(draft.outputTokens ?? null, 'outputTokens'),
    // What a run that sent a message keeps (ADR 0068): the day it was about
    // and the message's id. Absent on every other run, so no migration.
    ...(draft.about === undefined ? {} : { about: requireDayKey(draft.about, 'about') }),
    ...(draft.messageId === undefined ? {} : { messageId: requireMessageId(draft.messageId) }),
    createdAt: now(),
  };
}

/**
 * @param {unknown} value
 * @returns {number}
 */
function requireMessageId(value) {
  if (!Number.isSafeInteger(value)) throw new Error('messageId must be a whole number, received ' + JSON.stringify(value));
  return /** @type {number} */ (value);
}

/**
 * @param {unknown} value
 * @param {string} field
 * @returns {string | null}
 */
function requireNullableDayKey(value, field) {
  return value === null ? null : requireDayKey(value, field);
}

/**
 * @param {unknown} value
 * @param {string} field
 * @returns {boolean}
 */
function requireBoolean(value, field) {
  if (typeof value !== 'boolean') {
    throw new Error(field + ' must be a boolean, received ' + JSON.stringify(value));
  }
  return value;
}

/**
 * @param {unknown} value
 * @param {string} field
 * @returns {number}
 */
function requireNumber(value, field) {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    throw new Error(field + ' must be a number, received ' + JSON.stringify(value));
  }
  return value;
}

/**
 * A meal's number (ADR 0019): a non-negative integer, or null for unknown.
 * Never a fraction and never a negative -- a gram of fat is not a place for
 * a model's rounding noise to be stored.
 *
 * @param {unknown} value
 * @param {string} field
 * @returns {number | null}
 */
function requireNullableCount(value, field) {
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new Error(field + ' must be a non-negative integer or null, received ' + JSON.stringify(value));
  }
  return value;
}

/**
 * @param {unknown} value
 * @param {string} field
 * @returns {string[]}
 */
function requireStringArray(value, field) {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
    throw new Error(field + ' must be an array of strings, received ' + JSON.stringify(value));
  }
  return value;
}

/**
 * A task's tags as stored: trimmed, lowercased, each once -- "Billing" and
 * "billing " are one tag. A blank one is refused rather than dropped, so a
 * caller never believes it saved a tag that silently vanished.
 *
 * @param {unknown} value
 * @returns {string[]}
 */
function requireTags(value) {
  const tags = requireStringArray(value, 'tags').map((tag) => tag.trim().toLowerCase());
  if (tags.includes('')) throw new Error('tags must not be blank');
  return [...new Set(tags)];
}

/**
 * A shallow check: is this an array at all. Used for fields whose elements
 * are structured (meals, habits, finance categories) but that this store
 * layer does not otherwise validate the shape of -- the same depth create
 * validates them to today.
 *
 * @param {unknown} value
 * @param {string} field
 * @returns {unknown[]}
 */
function requireArray(value, field) {
  if (!Array.isArray(value)) {
    throw new Error(field + ' must be an array, received ' + JSON.stringify(value));
  }
  return value;
}

/**
 * @param {unknown} value
 * @param {string} field
 * @returns {Record<string, unknown>}
 */
function requireRecord(value, field) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(field + ' must be an object, received ' + JSON.stringify(value));
  }
  return /** @type {Record<string, unknown>} */ (value);
}

/**
 * A shallow check, matching the depth create already validates this field
 * to: null, or an object. The shape of an ExternalOrigin is not enforced
 * here any more than it is on the create path.
 *
 * @param {unknown} value
 * @param {string} field
 * @returns {Record<string, unknown> | null}
 */
function requireNullableObject(value, field) {
  return value === null ? null : requireRecord(value, field);
}

/**
 * @param {unknown} value
 * @param {string} field
 * @returns {{ current: number, target: number } | null}
 */
function requireProgress(value, field) {
  if (value === null) return null;
  const { current, target } = requireRecord(value, field);
  // Whole numbers, a target of at least one; current may pass the target --
  // doing more than you promised is not refused (docs/domain.md).
  if (
    typeof current !== 'number' || typeof target !== 'number' ||
    !Number.isInteger(current) || !Number.isInteger(target) || current < 0 || target < 1
  ) {
    throw new Error(
      field + ' must be null or { current, target }, whole numbers with current >= 0 and target >= 1, received ' +
        JSON.stringify(value)
    );
  }
  return { current, target };
}

/**
 * At least one, ordered, non-overlapping, half-open day-key range; only the
 * last may be open (`to: null`). Mirrors the invariant isActiveOn (in
 * lib/domain/derive/habits.js) assumes already holds -- see ADR 0015. Empty
 * is rejected: a habit with no period could never be active on any day.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
function arePeriodsWellFormed(value) {
  if (!Array.isArray(value) || value.length === 0) return false;
  for (let index = 0; index < value.length; index += 1) {
    const period = value[index];
    if (typeof period !== 'object' || period === null || Array.isArray(period)) return false;
    if (!isDayKey(period.from)) return false;
    if (period.to !== null && !isDayKey(period.to)) return false;
    if (period.to !== null && period.to < period.from) return false;
    if (index < value.length - 1) {
      if (period.to === null) return false;
      const next = value[index + 1];
      if (typeof next !== 'object' || next === null || !isDayKey(next.from) || next.from < period.to) return false;
    }
  }
  return true;
}

/**
 * A period's weekdays: ISO 1 (Monday) to 7 (Sunday), at least one, no
 * repeats, ascending -- so two equal schedules are equal arrays. A habit
 * expected on no day is an archived habit, and archiving has its own action
 * (ADR 0029).
 *
 * @param {unknown} value
 * @returns {boolean}
 */
function areWeekdaysWellFormed(value) {
  if (!Array.isArray(value) || value.length === 0) return false;
  return value.every(
    (day, index) => Number.isInteger(day) && day >= 1 && day <= 7 && (index === 0 || day > value[index - 1])
  );
}

/**
 * A set of weekdays as a caller sends it -- a set, so in any order -- made
 * into the shape a period stores: ascending, so two equal schedules are
 * equal arrays and saving the days already there changes nothing.
 *
 * @param {unknown} value
 * @param {string} field
 * @returns {number[]}
 */
function requireWeekdays(value, field) {
  const sorted = Array.isArray(value) ? [...value].sort((a, b) => a - b) : value;
  if (!areWeekdaysWellFormed(sorted)) {
    throw new Error(
      field + ' must be ISO weekdays 1-7 (Monday is 1), at least one and without repeats, received ' +
        JSON.stringify(value)
    );
  }
  return /** @type {number[]} */ (sorted);
}

/**
 * Archiving closes the open period at today; restoring opens a new one from
 * today, with the last period's days and target -- restoring means "as it
 * was". A closed period is never mutated and never dropped -- that is the
 * bug ADR 0015 exists to prevent, since it would make every day the habit
 * *was* active invisible.
 *
 * Both directions are idempotent: asking for the state a habit is already in
 * leaves its periods exactly as they were, so a double-click cannot stack up
 * empty periods.
 *
 * @param {import('../../domain/types.js').HabitPeriod[]} periods
 * @param {boolean} archived
 * @returns {import('../../domain/types.js').HabitPeriod[]}
 */
function setArchived(periods, archived) {
  const last = periods[periods.length - 1];
  const isOpen = last !== undefined && last.to === null;
  if (archived === !isOpen) return periods;

  return archived
    ? [...periods.slice(0, -1), { ...last, to: today() }]
    : [...periods, { from: today(), to: null, days: last.days, target: last.target }];
}

/**
 * A change of what is expected of a habit -- its days, its target, or both
 * in one -- counts from today, the way archiving and restoring do (ADR
 * 0029): the open period is closed at today and a new one opens from today,
 * so every day before keeps the schedule and the target it was measured
 * against.
 *
 * Saving what is already there changes nothing. A period opened today is
 * amended rather than closed, so three tries in a minute leave one period,
 * not two empty ones -- the only case a period is changed, and it is never
 * a closed one. Amended back to what the period closed this morning had, it
 * goes, and that period is open again: the habit is as it was, not two
 * ranges saying the same thing. An archived habit is refused: restore it
 * first, or the change would land on a period that is over.
 *
 * @param {import('../../domain/types.js').HabitPeriod[]} periods
 * @param {{ days?: number[], target?: number }} change days already sorted
 * @returns {import('../../domain/types.js').HabitPeriod[]}
 */
function setExpectation(periods, change) {
  const last = periods[periods.length - 1];
  const days = change.days ?? last.days;
  const target = change.target === undefined ? last.target : change.target;
  if (days.join() === last.days.join() && target === last.target) return periods;

  if (last.to !== null) {
    throw new Error('the habit is archived: restore it before changing its days or target');
  }
  if (last.from === today()) {
    const previous = periods[periods.length - 2];
    if (
      previous !== undefined &&
      previous.to === today() &&
      previous.days.join() === days.join() &&
      previous.target === target
    ) {
      return [...periods.slice(0, -2), { ...previous, to: null }];
    }
    return [...periods.slice(0, -1), { ...last, days, target }];
  }
  return [...periods.slice(0, -1), { ...last, to: today() }, { from: today(), to: null, days, target }];
}

/**
 * @param {unknown} value
 * @param {string} field
 * @returns {import('../../domain/types.js').Habit}
 */
function requireHabit(value, field) {
  const habit = requireRecord(value, field);
  if (habit.type !== 'check' && habit.type !== 'counter') {
    throw new Error(
      field + '.type must be one of ' + HABIT_TYPES.join(', ') + ', received ' + JSON.stringify(habit.type)
    );
  }
  const label = requireText(habit.label, field + '.label');
  if (label.length > 60) throw new Error(field + '.label must be 60 characters or fewer');

  // A target on the habit is the shape before ADR 0029: refused rather than
  // dropped, because a writer still sending it believes it means something.
  if (Object.hasOwn(habit, 'target')) {
    throw new Error(field + '.target is not a field of a habit: each period carries its target (ADR 0029)');
  }

  if (!arePeriodsWellFormed(habit.periods)) {
    throw new Error(
      field + '.periods must be ordered, non-overlapping day-key ranges with only the last one open'
    );
  }
  const periods = /** @type {Record<string, unknown>[]} */ (habit.periods).map((period, index) => {
    const at = field + '.periods[' + index + ']';
    if (!areWeekdaysWellFormed(period.days)) {
      throw new Error(
        at + '.days must be ISO weekdays 1-7, at least one, ascending and without repeats, received ' +
          JSON.stringify(period.days)
      );
    }
    const target = period.target;
    if (habit.type === 'check' && target !== null) {
      throw new Error(at + '.target must be null for a check habit, received ' + JSON.stringify(target));
    }
    if (habit.type === 'counter' && (typeof target !== 'number' || !Number.isInteger(target) || target < 1)) {
      throw new Error(
        at + '.target must be an integer of at least 1 for a counter habit, received ' + JSON.stringify(target)
      );
    }
    return { from: period.from, to: period.to, days: period.days, target };
  });

  // Counted from a time area (ADR 0039): one of TIME_AREAS, on a check only
  // -- a counter's day is a count, and time says only whether. Absent, or
  // null, is a habit ticked by hand, and is stored as no key at all.
  const countedFrom = habit.countedFrom ?? null;
  if (countedFrom !== null) {
    if (!isTimeArea(countedFrom)) {
      throw new Error(
        field + '.countedFrom must be one of ' + TIME_AREA_KEYS.join(', ') + ' or null, received ' + JSON.stringify(countedFrom)
      );
    }
    if (habit.type !== 'check') {
      throw new Error(field + '.countedFrom is for a check habit only: a counter is counted by hand');
    }
  }

  return /** @type {any} */ ({
    id: requireText(habit.id, field + '.id'),
    label,
    type: habit.type,
    periods,
    ...(countedFrom === null ? {} : { countedFrom }),
  });
}

/**
 * @param {unknown} value
 * @param {string} field
 * @returns {import('../../domain/types.js').Habit[]}
 */
function requireHabits(value, field) {
  return requireArray(value, field).map((habit, index) => requireHabit(habit, field + '[' + index + ']'));
}

/**
 * A logged value's type follows from the habit it belongs to: a check takes
 * a boolean, a counter a non-negative integer (it may run past its target,
 * but never below zero -- see docs/spec.md's Habits section).
 *
 * @param {import('../../domain/types.js').Habit} habit
 * @param {unknown} value
 * @returns {boolean | number}
 */
function requireHabitValue(habit, value) {
  if (habit.type === 'check') return requireBoolean(value, 'value');
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new Error('value must be a non-negative integer for a counter habit, received ' + JSON.stringify(value));
  }
  return value;
}

/**
 * Validates a patch against a fixed set of updatable fields before it
 * reaches the record -- the same fields and validators the create path
 * already uses. An unknown key is rejected outright rather than written
 * through; a known field runs through its validator, which rejects the
 * wrong type the same way create would.
 *
 * Never include an entity's identity or timestamp fields in `fields`:
 * applyPatch (or the equivalent inline merge) re-asserts those afterwards,
 * but the real protection is that a patch mentioning them is rejected here,
 * before it gets that far.
 *
 * @param {Record<string, unknown>} patch
 * @param {Record<string, (value: unknown) => unknown>} fields
 * @returns {Record<string, unknown>}
 */
function validatePatch(patch, fields) {
  /** @type {Record<string, unknown>} */
  const validated = {};
  for (const key of Object.keys(patch)) {
    const validate = fields[key];
    if (!validate) throw new Error('unknown field in patch: ' + key);
    validated[key] = validate(patch[key]);
  }
  return validated;
}

/**
 * A value as it will read back from the document: JSON, with `undefined`
 * dropped and missing as null -- so the record create returns is the record
 * every later read returns.
 *
 * @param {unknown} value
 * @param {string} field
 * @returns {any}
 */
function asStoredJson(value, field) {
  try {
    return JSON.parse(JSON.stringify(value ?? null));
  } catch (error) {
    throw new Error(field + ' must be plain JSON: ' + (errorMessage(error)));
  }
}

/**
 * Where an action came from: a kind in ACTION_ORIGINS and the record it was
 * made for, or null.
 *
 * @param {unknown} value
 * @returns {import('../../domain/types.js').ActionOrigin}
 */
function requireActionOrigin(value) {
  const origin = requireRecord(value, 'origin');
  const type = requireOneOf(origin.type, 'origin.type', ACTION_ORIGINS);
  const id = origin.id === null || origin.id === undefined ? null : requireRef(origin.id, 'origin.id');
  return { type: /** @type {import('../../domain/types.js').ActionOrigin['type']} */ (type), id };
}

/**
 * The statuses an action record is written with. `undone` is reached only
 * by updateActionRecord, from `done`, and `discarded` only from `proposed`:
 * a record is never created undone or discarded (ADR 0080).
 */
const ACTION_CREATE_STATUSES = ['done', 'failed', 'proposed'];

/**
 * The moves an action record's status may make, from what to what (ADR
 * 0080): a done one undone; a proposal accepted -- made, so done -- or
 * discarded. Nothing comes back from undone or discarded.
 *
 * @type {Readonly<Record<string, readonly string[]>>}
 */
const ACTION_STATUS_MOVES = Object.freeze({ done: ['undone'], proposed: ['done', 'discarded'] });

/** The answers to a review's three questions, in the order they are asked. */
const REVIEW_ANSWER_FIELDS = /** @type {const} */ (['worked', 'heldBack', 'change']);

/** The fields a review save may name (ADR 0034). */
const REVIEW_SAVE_FIELDS = ['period', 'from', 'answers', 'lever', 'completed'];

/**
 * The first day of the period a day key falls in. `week` is the only period
 * today (REVIEW_PERIODS); a new one adds its rule here.
 *
 * @param {string} period
 * @param {string} day
 * @returns {string}
 */
function periodStart(period, day) {
  void period;
  return weekDayKeys(day)[0];
}

/**
 * A review's address: a known period and the first day of one. A review that
 * has not happened yet is refused -- nobody reviews a week that has not
 * started (ADR 0034).
 *
 * @param {unknown} periodValue
 * @param {unknown} fromValue
 * @returns {{ period: string, from: string }}
 */
function requireReviewAddress(periodValue, fromValue) {
  const period = requireOneOf(periodValue, 'period', REVIEW_PERIODS);
  const from = requireDayKey(fromValue, 'from');
  if (periodStart(period, from) !== from) {
    throw new Error('from must be the first day of its ' + period + ' (a Monday), received ' + JSON.stringify(from));
  }
  if (from > periodStart(period, today())) {
    throw new Error('from must not be after the current ' + period + ', received ' + JSON.stringify(from));
  }
  return { period, from };
}

/**
 * Reading or deleting needs only a known period and a day: a week that was
 * never reviewed, or has not begun, is "none", not an error.
 *
 * @param {unknown} period
 * @param {unknown} from
 * @returns {{ period: string, from: string }}
 */
function requireReviewAddressForRead(period, from) {
  return {
    period: requireOneOf(period, 'period', REVIEW_PERIODS),
    from: requireDayKey(from, 'from'),
  };
}

/**
 * @param {unknown} value
 * @param {string} field
 * @param {number} max
 * @returns {string}
 */
function requireReviewText(value, field, max) {
  const text = requireString(value, field);
  if (text.length > max) {
    throw new Error(field + ' must be at most ' + max + ' characters, received ' + text.length);
  }
  return text;
}

/**
 * @param {Record<string, unknown>} input
 * @returns {{ answers: Record<string, string>, lever?: string, completed: boolean }}
 */
function validateReviewFields(input) {
  for (const key of Object.keys(input)) {
    if (!REVIEW_SAVE_FIELDS.includes(key)) throw new Error('unknown field in review: ' + key);
  }
  /** @type {Record<string, string>} */
  const answers = {};
  if (input.answers !== undefined) {
    const given = input.answers;
    if (given === null || typeof given !== 'object' || Array.isArray(given)) {
      throw new Error('answers must be an object, received ' + JSON.stringify(given));
    }
    for (const [key, value] of Object.entries(given)) {
      if (!REVIEW_ANSWER_FIELDS.includes(/** @type {any} */ (key))) throw new Error('unknown answer: ' + key);
      answers[key] = requireReviewText(value, 'answers.' + key, limits.reviewAnswerMaxLength);
    }
  }
  if (input.completed !== undefined && input.completed !== true) {
    throw new Error('completed can only be true, received ' + JSON.stringify(input.completed));
  }
  return {
    answers,
    ...(input.lever === undefined
      ? {}
      : { lever: requireReviewText(input.lever, 'lever', limits.reviewLeverMaxLength) }),
    completed: input.completed === true,
  };
}

/** The fields an experiment is declared with (ADR 0089). */
const EXPERIMENT_DECLARE_FIELDS = ['change', 'measure', 'from', 'to', 'habitIds'];

/** What may change on an open experiment, and on a closed one. */
const EXPERIMENT_OPEN_FIELDS = ['change', 'measure', 'from', 'to'];
const EXPERIMENT_CLOSED_FIELDS = ['verdict', 'note'];

/**
 * A line an experiment holds: trimmed, at most `limits.experimentLineMaxLength`.
 *
 * @param {unknown} value
 * @param {string} field
 * @param {{ required: boolean }} options
 * @returns {string}
 */
function requireExperimentLine(value, field, { required }) {
  const text = required ? requireText(value, field) : requireString(value ?? '', field).trim();
  if (text.length > limits.experimentLineMaxLength) {
    throw new Error(field + ' must be at most ' + limits.experimentLineMaxLength + ' characters, received ' + text.length);
  }
  return text;
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function requireExperimentNote(value) {
  const text = requireString(value, 'note').trim();
  if (text.length > limits.experimentNoteMaxLength) {
    throw new Error('note must be at most ' + limits.experimentNoteMaxLength + ' characters, received ' + text.length);
  }
  return text;
}

/**
 * The habits an experiment is measured by (ADR 0098): omitted means none,
 * otherwise distinct habit references, at most `limits.experimentHabitsMax`.
 * Whether each one exists is checked inside the write, against the profile.
 *
 * @param {unknown} value
 * @returns {string[]}
 */
function requireExperimentHabitIds(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error('habitIds must be a list of habit references');
  const ids = value.map((id, index) => requireRefOfType(id, 'habitIds[' + index + ']', ['habit']));
  if (new Set(ids).size !== ids.length) throw new Error('habitIds names the same habit twice');
  if (ids.length > limits.experimentHabitsMax) {
    throw new Error('an experiment is measured by at most ' + limits.experimentHabitsMax + ' habits, received ' + ids.length);
  }
  return ids;
}

/**
 * @param {Record<string, unknown>} input
 * @param {readonly string[]} allowed
 * @param {string} what
 */
function refuseUnknownFields(input, allowed, what) {
  for (const key of Object.keys(input)) {
    if (!allowed.includes(key)) throw new Error('unknown field in ' + what + ': ' + key);
  }
}

/**
 * An experiment's stretch: between `limits.experimentMinDays` and
 * `limits.experimentMaxDays` days, both ends counted.
 *
 * @param {string} from
 * @param {string} to
 */
function requireExperimentSpan(from, to) {
  const days = daysBetween(from, to) + 1;
  if (days < limits.experimentMinDays || days > limits.experimentMaxDays) {
    throw new Error(
      'an experiment runs ' + limits.experimentMinDays + ' to ' + limits.experimentMaxDays +
        ' days, from ' + from + ' to ' + to + ' is ' + days
    );
  }
}

/**
 * A first day: today or later, and not further ahead than
 * `limits.experimentStartWithinDays`. An experiment declared after it began
 * would let any stretch be called one once it looks good (ADR 0089).
 *
 * @param {unknown} value
 * @returns {string}
 */
function requireExperimentStart(value) {
  const from = requireDayKey(value, 'from');
  const todayKey = today();
  if (from < todayKey) throw new Error('an experiment starts today or later, received ' + from);
  if (daysBetween(todayKey, from) > limits.experimentStartWithinDays) {
    throw new Error('an experiment starts within ' + limits.experimentStartWithinDays + ' days, received ' + from);
  }
  return from;
}

/**
 * Two experiments at once could not tell which change did what, so no day is
 * shared with another one -- an ended or closed one by the days it ran.
 *
 * @param {import('../../domain/types.js').Experiment[]} experiments
 * @param {{ from: string, to: string }} span
 * @param {string | null} self the experiment being changed, left out
 */
function refuseExperimentOverlap(experiments, span, self) {
  const clash = experiments.find((other) => other.id !== self && spansOverlap({ from: other.from, to: lastDayOf(other) }, span));
  if (clash !== undefined) {
    throw new Error(
      'another experiment runs from ' + clash.from + ' to ' + lastDayOf(clash) + ': one at a time, or neither can say what did what'
    );
  }
}

/** The fields an if-then commitment is made with, and corrected (ADR 0090). */
const COMMITMENT_CREATE_FIELDS = ['when', 'action', 'goalId'];
const COMMITMENT_EDIT_FIELDS = ['when', 'action'];

/**
 * One half of a commitment, its "if" or its "then": non-blank, one line.
 *
 * @param {unknown} value
 * @param {string} field
 * @returns {string}
 */
function requireCommitmentLine(value, field) {
  const text = requireText(value, field);
  if (text.length > limits.commitmentLineMaxLength) {
    throw new Error(field + ' must be at most ' + limits.commitmentLineMaxLength + ' characters, received ' + text.length);
  }
  return text;
}

/** The fields an item of the weekly reading is kept or discarded with (ADR 0091). */
const INSIGHT_FIELDS = ['week', 'kind', 'text', 'cites', 'status'];

/** The longest ref an item may cite: a figure's ref names its span and its subject. */
const INSIGHT_CITE_MAX_LENGTH = 200;

/**
 * The four fields every canonical entity carries.
 *
 * @param {string} type
 * @param {unknown} source
 * @returns {{ id: string, createdAt: string, updatedAt: string, source: any }}
 */
function envelope(type, source) {
  const at = now();
  return {
    id: createId(type),
    createdAt: at,
    updatedAt: at,
    source: /** @type {any} */ (requireOneOf(source, 'source', SOURCE_KINDS, 'user')),
  };
}

/**
 * Applies a patch without ever letting it rewrite identity or creation time.
 *
 * @template {{ id: string, createdAt: string, updatedAt: string }} T
 * @param {T} entity
 * @param {object} patch
 * @returns {T}
 */
function applyPatch(entity, patch) {
  Object.assign(entity, patch, {
    id: entity.id,
    createdAt: entity.createdAt,
    updatedAt: now(),
  });
  return entity;
}

/**
 * Newest first, optionally capped.
 *
 * @template T
 * @param {T[]} entries
 * @param {{ limit?: number } | undefined} options
 * @returns {T[]}
 */
function mostRecent(entries, options) {
  const ordered = [...entries].reverse();
  const limit = options?.limit;
  return typeof limit === 'number' ? ordered.slice(0, limit) : ordered;
}

/**
 * @param {string} dayKey
 * @returns {import('../../domain/types.js').DailyLog}
 */
function emptyDailyLog(dayKey) {
  return { date: dayKey, habits: {}, skips: {}, meals: [], measurements: [], notes: [], mood: null, energy: null, time: null };
}

/**
 * A stored log as it reads back. A log never given a mood, an energy, a time
 * or a skip reason has no key for it, and no migration adds one (ADR 0035,
 * 0037): the read does. v21 renamed every stored `rating` to `mood`, so no log
 * carries a rating.
 *
 * @param {import('../../domain/types.js').DailyLog | undefined} stored
 * @param {string} dayKey
 * @returns {import('../../domain/types.js').DailyLog}
 */
function readDailyLog(stored, dayKey) {
  return stored
    ? {
        ...stored,
        skips: stored.skips ?? {},
        mood: stored.mood ?? null,
        energy: stored.energy ?? null,
        time: stored.time ?? null,
      }
    : emptyDailyLog(dayKey);
}

/**
 * A day's skip reasons without those of the habits now complete that day: a
 * reason says why a habit was not kept, so it goes the moment the day is
 * (ADR 0037). Every write to a day's habit values passes through this, so a
 * reason is never left beside a complete value -- and so does every write to
 * its time, which keeps a habit counted from an area (ADR 0039).
 *
 * @param {import('../../domain/types.js').DailyLog} log
 * @param {import('../../domain/types.js').Habit[]} habits
 * @returns {import('../../domain/types.js').DailyLog['skips']}
 */
function skipsStillOpen(log, habits) {
  return Object.fromEntries(
    Object.entries(log.skips).filter(([habitId]) => {
      const habit = habits.find((entry) => entry.id === habitId);
      return habit === undefined || !isComplete(habit, log.date, habitValueOn(habit, log));
    })
  );
}

/**
 * Refuses a day's habit values that tick a habit counted from a time area
 * (ADR 0039), the way logHabitValue does: a value it already held -- a tick
 * from before the habit was counted from time -- may stay or go, never be
 * given.
 *
 * @param {import('../../domain/types.js').DailyLog} log the day as stored
 * @param {Record<string, unknown>} values the day's habit values after the write
 * @param {import('../../domain/types.js').Habit[]} habits
 * @returns {void}
 */
function refuseCountedValues(log, values, habits) {
  for (const habit of habits) {
    const area = countedFromArea(habit);
    if (area === null || !Object.hasOwn(values, habit.id) || values[habit.id] === log.habits[habit.id]) continue;
    throw new Error(countedFromRefusal({ label: habit.label, countedFrom: area }));
  }
}

/**
 * A day the time is written for: a day key, today or before it.
 *
 * @param {unknown} date
 * @returns {string}
 */
function requireTimeDay(date) {
  const dayKey = requireDayKey(date, 'date');
  if (dayKey > today()) throw new Error('date must not be in the future, received ' + JSON.stringify(date));
  return dayKey;
}

/**
 * Changes one day's time (ADR 0037) and nothing else on the day, writing no
 * event: time declared is a reading of the day, like its mood (ADR 0035).
 *
 * @param {string} dayKey
 * @param {(time: Record<string, number> | null) => Record<string, number> | null} change
 * @returns {Promise<import('../../domain/types.js').DailyLog>}
 */
function changeDayTime(dayKey, change) {
  return updateState((state) => {
    const log = readDailyLog(state.dailyLogs[dayKey], dayKey);
    log.time = change(log.time);
    // Time given to an area keeps the habits counted from it (ADR 0039),
    // and a day kept has no reason not to be (ADR 0037).
    log.skips = skipsStillOpen(log, state.profile.habits);
    state.dailyLogs[dayKey] = log;
    return log;
  });
}

/**
 * Sets or clears one of the day's readings, mood or energy (ADR 0037), the
 * one body behind setDayMood and setDayEnergy. Refuses a day after today and
 * anything but a whole number on the scale or null, before anything is
 * written; touches that field and nothing else -- not the other reading --
 * and writes no event: a reading of the day is not something that happened
 * in it (ADR 0035).
 *
 * @param {Record<string, unknown>} input
 * @param {import('../../domain/day-readings.js').DayReading} field
 * @returns {Promise<import('../../domain/types.js').DailyLog>}
 */
async function setDayReading(input, field) {
  const dayKey = requireDayKey(input.date, 'date');
  if (dayKey > today()) throw new Error('date must not be in the future, received ' + JSON.stringify(input.date));
  const value = input[field];
  if (!isDayReading(value)) {
    throw new Error(
      field + ' must be a whole number from ' + limits.dayReadingMin + ' to ' + limits.dayReadingMax +
        ' or null, received ' + JSON.stringify(value)
    );
  }

  return updateState((state) => {
    const log = readDailyLog(state.dailyLogs[dayKey], dayKey);
    log[field] = value;
    state.dailyLogs[dayKey] = log;
    return log;
  });
}

/**
 * @template {{ id: string }} T
 * @param {T[]} collection
 * @param {string} id
 * @param {string} label
 * @returns {T}
 */
function requireById(collection, id, label) {
  const found = collection.find((item) => item.id === id);
  if (!found) throw new Error('no ' + label + ' with id ' + id);
  return found;
}

/**
 * The fields an update may touch, one map per entity family, each validator
 * the same one create uses for that field. Never id, createdAt, updatedAt or
 * source: those identify or date the record, and a patch naming them is
 * rejected by validatePatch rather than silently overwritten.
 */

const TASK_PATCH_FIELDS = {
  title: (/** @type {unknown} */ v) => requireText(v, 'title'),
  note: (/** @type {unknown} */ v) => requireString(v, 'note'),
  // No fallback on a patch: a null band is a mistake to refuse, not a
  // request to reset the task to `today`.
  band: (/** @type {unknown} */ v) => requireOneOf(v, 'band', URGENCY_BANDS),
  bandSetOn: (/** @type {unknown} */ v) => requireDayKey(v, 'bandSetOn'),
  temperature: (/** @type {unknown} */ v) => requireOneOf(v, 'temperature', TEMPERATURES),
  tags: requireTags,
  position: (/** @type {unknown} */ v) => requireNumber(v, 'position'),
  completedAt: (/** @type {unknown} */ v) => requireNullableString(v, 'completedAt'),
};

const PERSON_PATCH_FIELDS = {
  name: (/** @type {unknown} */ v) => requireText(v, 'name'),
  organization: (/** @type {unknown} */ v) => requireString(v, 'organization'),
  kind: (/** @type {unknown} */ v) => requireString(v, 'kind'),
  note: (/** @type {unknown} */ v) => requireString(v, 'note'),
};

const GOAL_PATCH_FIELDS = {
  name: (/** @type {unknown} */ v) => requireText(v, 'name'),
  // No fallback on a patch: a null is a mistake to refuse, not a request to
  // reset the goal to a default.
  kind: (/** @type {unknown} */ v) => requireOneOf(v, 'kind', GOAL_KINDS),
  horizon: (/** @type {unknown} */ v) => requireOneOf(v, 'horizon', GOAL_HORIZONS),
  done: (/** @type {unknown} */ v) => requireBoolean(v, 'done'),
  progress: (/** @type {unknown} */ v) => requireProgress(v, 'progress'),
  targetDate: (/** @type {unknown} */ v) => requireNullableDayKey(v, 'targetDate'),
};

const MEMORY_PATCH_FIELDS = {
  type: (/** @type {unknown} */ v) => requireOneOf(v, 'type', MEMORY_TYPES, 'fact'),
  content: (/** @type {unknown} */ v) => requireText(v, 'content'),
  confidence: (/** @type {unknown} */ v) => requireNumber(v, 'confidence'),
  tags: (/** @type {unknown} */ v) => requireStringArray(v, 'tags'),
  validFrom: (/** @type {unknown} */ v) => requireNullableDayKey(v, 'validFrom'),
  validUntil: (/** @type {unknown} */ v) => requireNullableDayKey(v, 'validUntil'),
};

const JOURNAL_PATCH_FIELDS = {
  date: (/** @type {unknown} */ v) => requireJournalDay(v),
  text: (/** @type {unknown} */ v) => requireText(v, 'text'),
  tags: (/** @type {unknown} */ v) => requireStringArray(v, 'tags'),
};

const ACCOUNT_PATCH_FIELDS = {
  name: (/** @type {unknown} */ v) => requireText(v, 'name'),
  kind: (/** @type {unknown} */ v) => requireOneOf(v, 'kind', ACCOUNT_KINDS, 'cash'),
  currency: (/** @type {unknown} */ v) => requireOneOf(v, 'currency', FINANCE_CURRENCIES),
  origin: (/** @type {unknown} */ v) => requireNullableObject(v, 'origin'),
  // Not a field: a request to set or clear `archivedOn`, which updateAccount
  // turns into the day itself, as a habit's `archived` is (ADR 0015).
  archived: (/** @type {unknown} */ v) => requireBoolean(v, 'archived'),
  valuation: (/** @type {unknown} */ v) => requireOneOf(v, 'valuation', ACCOUNT_VALUATIONS),
  taxClass: (/** @type {unknown} */ v) => requireOneOf(v, 'taxClass', TAX_CLASSES),
};

// A hand correction of a trade. Its account is not here: a trade moved to
// another holding is a different trade.
const TRADE_PATCH_FIELDS = {
  date: (/** @type {unknown} */ v) => requireDayKey(v, 'date'),
  direction: (/** @type {unknown} */ v) => requireOneOf(v, 'direction', TRADE_DIRECTIONS),
  units: requireUnits,
  price: (/** @type {unknown} */ v) => requireNonNegativeMinorUnits(v, 'price'),
  fee: (/** @type {unknown} */ v) => requireNonNegativeMinorUnits(v, 'fee'),
};

// A hand correction of a price, for the same reason without its account.
const PRICE_PATCH_FIELDS = {
  date: (/** @type {unknown} */ v) => requireDayKey(v, 'date'),
  price: (/** @type {unknown} */ v) => requireNonNegativeMinorUnits(v, 'price'),
};

// A hand correction of a balance. The account and the currency are not
// here: a balance moved to another account is a different balance.
const OBSERVATION_PATCH_FIELDS = {
  amount: (/** @type {unknown} */ v) => requireMinorUnits(v, 'amount'),
  date: (/** @type {unknown} */ v) => requireDayKey(v, 'date'),
};

// The source's zone and the user's (ADR 0023), each validator the one
// createTransaction uses. A hand correction may touch either; a re-import
// only the first.
const TRANSACTION_SOURCE_FIELDS = {
  date: (/** @type {unknown} */ v) => requireDayKey(v, 'date'),
  amount: requireSignedAmount,
  currency: requireCurrency,
  description: (/** @type {unknown} */ v) => requireString(v, 'description'),
  accountId: (/** @type {unknown} */ v) => requireRefOfType(v, 'accountId', ['account']),
};

const TRANSACTION_PATCH_FIELDS = {
  ...TRANSACTION_SOURCE_FIELDS,
  counterAccountId: (/** @type {unknown} */ v) =>
    v === null ? null : requireRefOfType(v, 'counterAccountId', ['account']),
  categoryId: (/** @type {unknown} */ v) => (v === null ? null : requireString(v, 'categoryId')),
  notCounted: (/** @type {unknown} */ v) => requireBoolean(v, 'notCounted'),
  countedOver: requireCountedOver,
  tags: requireTags,
  note: (/** @type {unknown} */ v) => requireString(v, 'note'),
  origin: (/** @type {unknown} */ v) => requireNullableObject(v, 'origin'),
};

// What managing a category may change (#136). `kind` only at the top level,
// `parentId` only to another parent -- updateFinanceCategory checks both
// against the rest of the categories.
const CATEGORY_PATCH_FIELDS = {
  name: (/** @type {unknown} */ v) => requireText(v, 'name'),
  kind: (/** @type {unknown} */ v) => requireOneOf(v, 'kind', CATEGORY_KINDS),
  parentId: (/** @type {unknown} */ v) => (v === null ? null : requireText(v, 'parentId')),
  fixedCost: (/** @type {unknown} */ v) => requireBoolean(v, 'fixedCost'),
  archived: (/** @type {unknown} */ v) => requireBoolean(v, 'archived'),
};

const PROFILE_PATCH_FIELDS = {
  name: (/** @type {unknown} */ v) => requireString(v, 'name'),
  role: (/** @type {unknown} */ v) => requireString(v, 'role'),
  city: (/** @type {unknown} */ v) => requireString(v, 'city'),
  focus: (/** @type {unknown} */ v) => requireString(v, 'focus'),
  habits: (/** @type {unknown} */ v) => requireHabits(v, 'habits'),
  calorieTarget: (/** @type {unknown} */ v) => requireNumber(v, 'calorieTarget'),
  baseCurrency: (/** @type {unknown} */ v) => requireString(v, 'baseCurrency'),
  // The day finance tracking started (ADR 0025), or null to clear it. Never
  // a day to come: a history that starts after today has nothing to draw.
  financeTrackedSince: (/** @type {unknown} */ v) => {
    const day = requireNullableDayKey(v, 'financeTrackedSince');
    if (day !== null && day > today()) throw new Error('financeTrackedSince must not be after today, received ' + day);
    return day;
  },
  // The target savings rate (ADR 0045), a whole percent within the limits,
  // or null for none. A ratio (0.2) is refused, not read as 0%: it is a
  // whole percent, as the rate is printed.
  financeSavingsTarget: (/** @type {unknown} */ v) => {
    if (v === null) return null;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < limits.savingsTargetMin || v > limits.savingsTargetMax) {
      throw new Error(
        'financeSavingsTarget must be a whole percent from ' + limits.savingsTargetMin + ' to ' + limits.savingsTargetMax +
          ', or null; received ' + JSON.stringify(v)
      );
    }
    return v;
  },
  // The account a finance sentence naming none is filed on (ADR 0026), or
  // null. That it is open and valued by balance is checked against the
  // accounts in updateProfile.
  defaultAccountId: (/** @type {unknown} */ v) => (v === null ? null : requireRefOfType(v, 'defaultAccountId', ['account'])),
};

/**
 * Refuses a default account that is not an open account valued by balance:
 * a capture filed on it must be able to move it (ADR 0026).
 *
 * @param {import('./file.js').PersonalOsState} state
 * @param {string} accountId
 * @returns {void}
 */
function requireDefaultAccount(state, accountId) {
  const account = requireById(state.accounts, accountId, 'account');
  if (isMovableAccount(account)) return;
  if (account.archivedOn !== null) throw new Error(account.name + ' is archived and cannot be the default account');
  throw new Error('the default account must be valued by balance; ' + account.name + ' is valued by units');
}

/**
 * Clears the default account when the account stops being one it can be --
 * archived, deleted or valued by units -- so a capture never files on it.
 *
 * @param {import('./file.js').PersonalOsState} state
 * @param {string} accountId
 * @returns {void}
 */
function releaseDefaultAccount(state, accountId) {
  if (state.profile.defaultAccountId === accountId) state.profile = { ...state.profile, defaultAccountId: null };
}

/**
 * What a hand edit of one habit may touch. `type` is deliberately absent:
 * a check's history is booleans and a counter's is numbers, so flipping the
 * type would reinterpret every day already logged. `archived`, `days` and
 * `target` are here but are not fields of the habit -- they are requests to
 * close or open a period (ADR 0015, ADR 0029), which updateHabit turns into
 * the period edit itself.
 */
const HABIT_PATCH_FIELDS = {
  label: (/** @type {unknown} */ v) => requireText(v, 'label'),
  // Checked whole with the habit it lands on (requireHabit): only a check,
  // only an area. null takes it back to ticked by hand.
  countedFrom: (/** @type {unknown} */ v) => v,
  target: (/** @type {unknown} */ v) => requireNumber(v, 'target'),
  days: (/** @type {unknown} */ v) => requireWeekdays(v, 'days'),
  archived: (/** @type {unknown} */ v) => requireBoolean(v, 'archived'),
};

const DAILY_LOG_PATCH_FIELDS = {
  habits: (/** @type {unknown} */ v) => requireRecord(v, 'habits'),
  meals: (/** @type {unknown} */ v) => requireArray(v, 'meals'),
  measurements: (/** @type {unknown} */ v) => requireArray(v, 'measurements'),
  notes: (/** @type {unknown} */ v) => requireStringArray(v, 'notes'),
};

// A hand correction on the Nutrition card. `estimated` is not here: any
// correction clears it (updateMeal), and nothing may set it back by hand.
const MEAL_PATCH_FIELDS = {
  name: (/** @type {unknown} */ v) => requireText(v, 'name'),
  time: (/** @type {unknown} */ v) => requireNullableTimeString(v, 'time'),
  calories: (/** @type {unknown} */ v) => requireNullableCount(v, 'calories'),
  protein: (/** @type {unknown} */ v) => requireNullableCount(v, 'protein'),
  carbs: (/** @type {unknown} */ v) => requireNullableCount(v, 'carbs'),
  fat: (/** @type {unknown} */ v) => requireNullableCount(v, 'fat'),
};

const SYNC_STATE_PATCH_FIELDS = {
  lastRunAt: (/** @type {unknown} */ v) => requireNullableString(v, 'lastRunAt'),
  status: (/** @type {unknown} */ v) => requireOneOf(v, 'status', ['ok', 'error', 'never'], 'never'),
  error: (/** @type {unknown} */ v) => requireString(v, 'error'),
  itemCount: (/** @type {unknown} */ v) => requireNumber(v, 'itemCount'),
};

/**
 * The changes an action record takes: undone, from done; a proposal
 * accepted, with the params it was made with and what it wrote, or
 * discarded (ACTION_STATUS_MOVES). Its name, day and origin stay.
 */
const ACTION_PATCH_FIELDS = {
  status: (/** @type {unknown} */ v) => requireOneOf(v, 'status', ['undone', 'done', 'discarded']),
  error: (/** @type {unknown} */ v) => requireNullableString(v, 'error'),
  params: (/** @type {unknown} */ v) => asStoredJson(requireRecord(v, 'params'), 'params'),
  recordRef: (/** @type {unknown} */ v) => (v === null ? null : requireRef(v, 'recordRef')),
  before: (/** @type {unknown} */ v) => asStoredJson(v, 'before'),
};

const CAPTURE_PATCH_FIELDS = {
  destination: (/** @type {unknown} */ v) => requireOneOf(v, 'destination', DESTINATIONS, 'memory'),
  // Only the classifier's answer: a capture is never patched back to
  // `unclassified`, and updateCapture refuses a route on one that has one.
  route: (/** @type {unknown} */ v) => requireOneOf(v, 'route', ['model', 'rules']),
};

// title/date/startTime/endTime/calendarLabel/origin are the sync's to
// overwrite (ADR 0014) -- only upsertAppointmentByOrigin touches them. A
// hand patch through this map may only touch what the user owns, plus the
// `confirmed` flag a sync clears when the source stops mentioning it.
const APPOINTMENT_PATCH_FIELDS = {
  note: (/** @type {unknown} */ v) => requireString(v, 'note'),
  confirmed: (/** @type {unknown} */ v) => requireBoolean(v, 'confirmed'),
};

/**
 * The finance rows the seed put in a data file (#112): a row it ships, by
 * id, or one marked `seed` -- not by `source` alone, since the seed's
 * transactions say `integration` and its snapshot `derived`. Anything on a
 * demo account goes with it, whoever wrote it, so no money is left pointing
 * at nothing. One answer for removing them and for asking whether any are
 * left (the statement and ledger imports refuse to write until none are).
 *
 * @param {import('./file.js').PersonalOsState} state
 * @param {import('./file.js').PersonalOsState} seed
 */
function selectDemoFinance(state, seed) {
  /** @param {{ id: string, source: string }[]} shipped */
  const isDemo = (shipped) => {
    const ids = new Set(shipped.map((row) => row.id));
    return (/** @type {{ id: string, source: string }} */ row) => row.source === 'seed' || ids.has(row.id);
  };
  const accounts = state.accounts.filter(isDemo(seed.accounts));
  const removedAccounts = new Set(accounts.map((account) => account.id));
  /** @param {{ accountId: string, counterAccountId?: string | null }} row */
  const onRemovedAccount = (row) =>
    removedAccounts.has(row.accountId) || (typeof row.counterAccountId === 'string' && removedAccounts.has(row.counterAccountId));
  const demoObservation = isDemo(seed.observations);
  const demoTrade = isDemo(seed.trades);
  const demoPrice = isDemo(seed.prices);
  const demoTransaction = isDemo(seed.transactions);
  return {
    accounts,
    observations: state.observations.filter((row) => demoObservation(row) || onRemovedAccount(row)),
    trades: state.trades.filter((row) => demoTrade(row) || onRemovedAccount(row)),
    prices: state.prices.filter((row) => demoPrice(row) || onRemovedAccount(row)),
    transactions: state.transactions.filter((row) => demoTransaction(row) || onRemovedAccount(row)),
    snapshots: state.snapshots.filter(isDemo(seed.snapshots)),
  };
}

/**
 * One imported reading session, checked (ADR 0110).
 *
 * @param {unknown} input
 * @returns {Pick<import('../../domain/types.js').ReadingSession, 'startedAt' | 'seconds' | 'book' | 'origin'>}
 */
function requireReadingSession(input) {
  const draft = requireRecord(input, 'reading session');
  refuseUnknownFields(draft, ['startedAt', 'seconds', 'book', 'origin'], 'reading session');
  const origin = requireOrigin(draft.origin);
  if (origin === null) throw new Error('a reading session needs an origin with source and externalId');
  requireText(origin.externalId, 'origin.externalId');
  const at = typeof draft.startedAt === 'string' ? Date.parse(draft.startedAt) : NaN;
  if (Number.isNaN(at)) throw new Error('startedAt must be an instant, received ' + JSON.stringify(draft.startedAt));
  const seconds = draft.seconds;
  if (typeof seconds !== 'number' || !Number.isInteger(seconds) || seconds <= 0 || seconds > 86_400) {
    throw new Error('seconds must be a whole number from 1 to 86400, received ' + JSON.stringify(seconds));
  }
  return { startedAt: new Date(at).toISOString(), seconds, book: requireText(draft.book, 'book'), origin: /** @type {any} */ (origin) };
}

/** @type {import('../contract.js').StoreAdapter} */
export const jsonAdapter = {
  name: storageKind,

  async getProfile() {
    return (await readState()).profile;
  },

  async updateProfile(patch) {
    const validated = validatePatch(/** @type {Record<string, unknown>} */ (patch), PROFILE_PATCH_FIELDS);
    return updateState((state) => {
      if (typeof validated.defaultAccountId === 'string') requireDefaultAccount(state, validated.defaultAccountId);
      state.profile = { ...state.profile, ...validated };
      return state.profile;
    });
  },

  async getFinanceCategory(id) {
    return (await readState()).profile.financeCategories.find((category) => category.id === id) ?? null;
  },

  async createFinanceCategory(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const name = requireText(draft.name, 'name');
    const parentId = draft.parentId === undefined || draft.parentId === null ? null : requireText(draft.parentId, 'parentId');
    const fixedCost = requireBoolean(draft.fixedCost ?? false, 'fixedCost');
    const given = draft.kind === undefined || draft.kind === null ? null : requireOneOf(draft.kind, 'kind', CATEGORY_KINDS);

    return updateState((state) => {
      const categories = state.profile.financeCategories;
      /** @type {import('../../domain/types.js').FinanceCategory['kind']} */
      let kind = null;
      if (parentId === null) {
        kind = /** @type {any} */ (requireOneOf(given, 'kind', CATEGORY_KINDS));
      } else {
        const parent = requireTopLevelParent(categories, parentId);
        // A subcategory takes its parent's kind; one that says otherwise is a
        // contradiction to refuse, not to resolve.
        if (given !== null && given !== parent.kind) {
          throw new Error("a subcategory takes its parent's kind");
        }
      }
      /** @type {import('../../domain/types.js').FinanceCategory} */
      const category = { id: createId('category'), name, kind, parentId, fixedCost, archived: false };
      state.profile.financeCategories = [...categories, category];
      return category;
    });
  },

  async updateFinanceCategory(id, patch) {
    const validated = validatePatch(/** @type {Record<string, unknown>} */ (patch), CATEGORY_PATCH_FIELDS);

    return updateState((state) => {
      const categories = state.profile.financeCategories;
      const existing = requireById(categories, id, 'category');
      /** @type {Record<string, unknown>} */
      const changes = { ...validated };

      const moving = 'parentId' in changes && changes.parentId !== existing.parentId;
      // A subcategory sent its parent's own kind is no change at all.
      if (!moving && 'kind' in changes && existing.parentId !== null && changes.kind === categoryKind(id, categories)) {
        delete changes.kind;
      }
      if (!moving && 'kind' in changes && changes.kind !== existing.kind) {
        if (existing.parentId !== null) throw new Error("a subcategory takes its parent's kind; move it instead");
        if (isCategoryInUse(state, id)) {
          throw new Error('this category is in use, so its kind is fixed: last year\'s totals would flip between income and spending');
        }
      }

      if (moving) {
        if (changes.parentId === null) throw new Error('a subcategory moves under another parent; it cannot become a top-level category');
        if (changes.parentId === id) throw new Error('a category cannot be its own parent');
        if (categories.some((row) => row.parentId === id)) {
          throw new Error('this category has subcategories, so it cannot become one: categories have two levels');
        }
        const parent = requireTopLevelParent(categories, /** @type {string} */ (changes.parentId));
        // Never across kinds: a move must not turn spending into income.
        // A kind sent with a move must be the new parent's; it is never dropped.
        if ('kind' in changes && changes.kind !== parent.kind) throw new Error("a subcategory takes its parent's kind");
        if (parent.kind !== categoryKind(id, categories)) {
          throw new Error('a category moves only under a parent of the same kind, so spending never becomes income');
        }
        changes.kind = null;
      }

      const updated = { ...existing, ...changes };
      state.profile.financeCategories = categories.map((row) => (row.id === id ? updated : row));
      return updated;
    });
  },

  async deleteFinanceCategory(id) {
    await updateState((state) => {
      requireById(state.profile.financeCategories, id, 'category');
      // Money never points at nothing: a category in use is archived instead.
      if (isCategoryInUse(state, id)) throw new Error('this category is in use; archive it instead');
      // Its subcategories are unused too, and go with it.
      const removed = new Set(state.profile.financeCategories.filter((row) => row.id === id || row.parentId === id).map((row) => row.id));
      state.profile.financeCategories = state.profile.financeCategories.filter((row) => !removed.has(row.id));
      state.links = state.links.filter((link) => !removed.has(link.from) && !removed.has(link.to));
      return undefined;
    });
  },

  async createHabit(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    // Built whole and then run through the one habit validator, rather than
    // field by field: the rules that tie type to target live there, and a
    // second copy of them here is a second copy to get wrong.
    const habit = requireHabit(
      {
        id: createId('habit'),
        label: draft.label,
        type: draft.type,
        // A habit starts counting today, never retroactively -- yesterday
        // was not a day you failed at something you had not started.
        periods: [
          {
            from: today(),
            to: null,
            // Every day unless the caller says otherwise: a daily habit is
            // still one step to add.
            days: draft.days === undefined ? [...EVERY_WEEKDAY] : requireWeekdays(draft.days, 'days'),
            // Omitted means "not given" and becomes null; a target that is
            // present and wrong for the type is rejected rather than quietly
            // dropped -- a check habit arriving with a target means the
            // caller and the store disagree about what is being created.
            target: draft.target === undefined ? null : draft.target,
          },
        ],
        countedFrom: draft.countedFrom ?? null,
      },
      'habit'
    );

    return updateState((state) => {
      state.profile.habits = [...state.profile.habits, habit];
      return habit;
    });
  },

  async updateHabit(id, patch) {
    const validated = validatePatch(/** @type {Record<string, unknown>} */ (patch), HABIT_PATCH_FIELDS);
    const { archived, days, target, ...fields } = validated;

    return updateState((state) => {
      const existing = requireById(state.profile.habits, id, 'habit');
      // One or the other: a restore and a change in one write would edit an
      // archived habit behind its own back, so it is restored first and then
      // changed, as two writes (ADR 0029).
      if (archived !== undefined && (days !== undefined || target !== undefined)) {
        throw new Error('archive or restore a habit on its own, then change its days or target: restore it first');
      }
      const periods =
        archived !== undefined
          ? setArchived(existing.periods, Boolean(archived))
          : days !== undefined || target !== undefined
            ? setExpectation(existing.periods, {
                days: /** @type {number[] | undefined} */ (days),
                target: /** @type {number | undefined} */ (target),
              })
            : existing.periods;

      // countedFrom null is "ticked by hand", which requireHabit stores as no key.
      const updated = requireHabit({ ...existing, ...fields, periods }, 'habit');
      state.profile.habits = state.profile.habits.map((habit) => (habit.id === id ? updated : habit));
      return updated;
    });
  },

  async reorderHabits(ids) {
    const order = requireStringArray(ids, 'ids');

    return updateState((state) => {
      const current = state.profile.habits;
      // An exact permutation, not a subset and not a superset: anything else
      // would silently drop a habit or invent one, and the array *is* the
      // order, so there is no position field left behind to repair it from.
      const unique = new Set(order);
      if (
        unique.size !== order.length ||
        order.length !== current.length ||
        !current.every((habit) => unique.has(habit.id))
      ) {
        throw new Error('ids must be an exact permutation of the ' + current.length + ' existing habit ids');
      }

      state.profile.habits = order.map((habitId) => requireById(current, habitId, 'habit'));
      return state.profile.habits;
    });
  },

  async getTasks() {
    return (await readState()).tasks;
  },

  async getTask(id) {
    return (await readState()).tasks.find((task) => task.id === id) ?? null;
  },

  async createTask(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const title = requireText(draft.title, 'title');
    // 'overdue' is not in URGENCY_BANDS and cannot be requested: being late
    // is something time does to a task, never how it starts.
    const band = requireOneOf(draft.band, 'band', URGENCY_BANDS, 'today');
    const temperature = requireOneOf(draft.temperature, 'temperature', TEMPERATURES, 'warm');
    const bandSetOn = draft.bandSetOn === undefined
      ? toDayKey(new Date())
      : requireDayKey(draft.bandSetOn, 'bandSetOn');

    return updateState((state) => {
      /** @type {import('../../domain/types.js').Task} */
      const task = {
        ...envelope('task', draft.source),
        title,
        note: typeof draft.note === 'string' ? draft.note : '',
        band: /** @type {any} */ (band),
        bandSetOn,
        temperature: /** @type {any} */ (temperature),
        tags: draft.tags === undefined ? [] : requireTags(draft.tags),
        // New work enters at the head of its band, including work that
        // arrived from a capture while you were not looking.
        position: 0,
        completedAt: null,
      };

      for (const existing of state.tasks) {
        if (existing.band === task.band) existing.position += 1;
      }
      state.tasks.push(task);
      return task;
    });
  },

  async updateTask(id, patch) {
    const draft = /** @type {Record<string, unknown>} */ (patch);
    // Moving a task to a band restarts its clock. Without this, a task
    // dragged out of "overdue" back into "today" would still read as late.
    if (draft.band !== undefined && draft.bandSetOn === undefined) {
      draft.bandSetOn = toDayKey(new Date());
    }
    const validated = validatePatch(draft, TASK_PATCH_FIELDS);

    return updateState((state) => applyPatch(requireById(state.tasks, id, 'task'), validated));
  },

  async deleteTask(id) {
    await updateState((state) => {
      const index = state.tasks.findIndex((task) => task.id === id);
      if (index === -1) throw new Error('no task with id ' + id);
      state.tasks.splice(index, 1);
      state.links = state.links.filter((link) => link.from !== id && link.to !== id);
      return undefined;
    });
  },

  async getAppointments() {
    return (await readState()).appointments;
  },

  async getAppointment(id) {
    return (await readState()).appointments.find((appointment) => appointment.id === id) ?? null;
  },

  async createAppointment(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const title = requireText(draft.title, 'title');
    const date = requireDayKey(draft.date, 'date');
    const startTime = requireTimeString(draft.startTime, 'startTime');
    const endTime = requireNullableTimeString(draft.endTime, 'endTime');

    return updateState((state) => {
      /** @type {import('../../domain/types.js').Appointment} */
      const appointment = {
        ...envelope('appointment', draft.source),
        title,
        date,
        startTime,
        endTime,
        calendarLabel: typeof draft.calendarLabel === 'string' ? draft.calendarLabel : '',
        note: typeof draft.note === 'string' ? draft.note : '',
        confirmed: true,
        origin: requireOrigin(draft.origin),
      };
      state.appointments.push(appointment);
      return appointment;
    });
  },

  async updateAppointment(id, patch) {
    const validated = validatePatch(
      /** @type {Record<string, unknown>} */ (patch),
      APPOINTMENT_PATCH_FIELDS
    );
    return updateState((state) => {
      const target = requireById(state.appointments, id, 'appointment');
      return applyPatch(target, validated);
    });
  },

  async deleteAppointment(id) {
    await updateState((state) => {
      const index = state.appointments.findIndex((appointment) => appointment.id === id);
      if (index === -1) throw new Error('no appointment with id ' + id);
      state.appointments.splice(index, 1);
      state.links = state.links.filter((link) => link.from !== id && link.to !== id);
      return undefined;
    });
  },

  async upsertAppointmentByOrigin(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const origin = requireOrigin(draft.origin);
    if (origin === null) {
      throw new Error('upsertAppointmentByOrigin needs an origin with source and externalId');
    }
    const source = requireText(origin.source, 'origin.source');
    const externalId = requireText(origin.externalId, 'origin.externalId');
    const title = requireText(draft.title, 'title');
    const date = requireDayKey(draft.date, 'date');
    const startTime = requireTimeString(draft.startTime, 'startTime');
    const endTime = requireNullableTimeString(draft.endTime, 'endTime');

    // Found or made in one turn: two syncs of the same event make one appointment.
    return inTurn('appointment:' + source + ':' + externalId, async () => {
      const state = await readState();
      const existing = state.appointments.find(
        (appointment) =>
          appointment.origin !== null &&
          appointment.origin.source === source &&
          appointment.origin.externalId === externalId
      );

      if (existing === undefined) {
        return jsonAdapter.createAppointment({ ...draft, source: draft.source ?? 'integration' });
      }

      // Same two-zone split as upsertTransactionByOrigin (ADR 0009), extended
      // to appointments by ADR 0014: the sync owns the left column and never
      // touches note/links. Re-confirming the appointment here undoes any
      // earlier `confirmed: false` flag from a run where the source dropped it.
      return updateState((inner) => {
        const target = requireById(inner.appointments, existing.id, 'appointment');
        return applyPatch(target, {
          title,
          date,
          startTime,
          endTime,
          calendarLabel: typeof draft.calendarLabel === 'string' ? draft.calendarLabel : target.calendarLabel,
          confirmed: true,
          origin: { ...origin, syncedAt: now() },
        });
      });
    });
  },

  async getPeople() {
    return (await readState()).people;
  },

  async getPerson(id) {
    return (await readState()).people.find((person) => person.id === id) ?? null;
  },

  async createPerson(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const name = requireText(draft.name, 'name');

    return updateState((state) => {
      /** @type {import('../../domain/types.js').Person} */
      const person = {
        ...envelope('person', draft.source),
        name,
        organization: typeof draft.organization === 'string' ? draft.organization : '',
        kind: typeof draft.kind === 'string' ? draft.kind : '',
        note: typeof draft.note === 'string' ? draft.note : '',
      };
      state.people.push(person);
      return person;
    });
  },

  async updatePerson(id, patch) {
    const validated = validatePatch(/** @type {Record<string, unknown>} */ (patch), PERSON_PATCH_FIELDS);
    return updateState((state) => applyPatch(requireById(state.people, id, 'person'), validated));
  },

  async getGoals() {
    return (await readState()).goals;
  },

  async getGoal(id) {
    return (await readState()).goals.find((goal) => goal.id === id) ?? null;
  },

  async createGoal(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const name = requireText(draft.name, 'name');
    const kind = requireOneOf(draft.kind, 'kind', GOAL_KINDS, 'objective');
    // A horizon is a label you chose, never an expiry. Nothing in this
    // codebase may clear a goal because a week ended.
    const horizon = requireOneOf(draft.horizon, 'horizon', GOAL_HORIZONS, 'week');

    return updateState((state) => {
      /** @type {import('../../domain/types.js').Goal} */
      const goal = {
        ...envelope('goal', draft.source),
        name,
        kind: /** @type {any} */ (kind),
        horizon: /** @type {any} */ (horizon),
        horizonSetOn: toDayKey(new Date()),
        done: draft.done === true,
        progress: draft.progress === undefined ? null : requireProgress(draft.progress, 'progress'),
        targetDate:
          draft.targetDate === undefined || draft.targetDate === null
            ? null
            : requireDayKey(draft.targetDate, 'targetDate'),
      };
      state.goals.push(goal);
      return goal;
    });
  },

  async updateGoal(id, patch) {
    const validated = validatePatch(/** @type {Record<string, unknown>} */ (patch), GOAL_PATCH_FIELDS);
    return updateState((state) => {
      const goal = requireById(state.goals, id, 'goal');
      // What you closed stays as you closed it: a done goal is reopened
      // before anything else about it changes.
      if (goal.done && Object.keys(validated).some((key) => key !== 'done')) {
        throw new Error('reopen this goal before editing it');
      }
      // A different horizon is the promise made again, so its age starts
      // over (ADR 0021). The same horizon chosen again is not a change.
      if (validated.horizon !== undefined && validated.horizon !== goal.horizon) {
        validated.horizonSetOn = toDayKey(new Date());
      }
      return applyPatch(goal, validated);
    });
  },

  async deleteGoal(id) {
    await updateState((state) => {
      const index = state.goals.findIndex((goal) => goal.id === id);
      if (index === -1) throw new Error('no goal with id ' + id);
      state.goals.splice(index, 1);
      // Its if-then commitments go with it: one protecting nothing would
      // never be shown again (ADR 0090).
      const protecting = new Set(state.links.filter((link) => link.rel === 'protects' && link.to === id).map((link) => link.from));
      state.commitments = state.commitments.filter((commitment) => !protecting.has(commitment.id));
      state.links = state.links.filter((link) => link.from !== id && link.to !== id && !protecting.has(link.from));
      return undefined;
    });
  },

  async getReviews() {
    return [...(await readState()).reviews].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  },

  async getReview(period, from) {
    const address = requireReviewAddressForRead(period, from);
    const state = await readState();
    return state.reviews.find((r) => r.period === address.period && r.from === address.from) ?? null;
  },

  async saveReview(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const { period, from } = requireReviewAddress(draft.period, draft.from);
    const { answers, lever, completed } = validateReviewFields(draft);

    // One review per (period, from), found inside the write so two saves a
    // moment apart both land and a completion is counted once (ADR 0011).
    return updateState((state) => {
      let review = state.reviews.find((r) => r.period === period && r.from === from);
      if (review === undefined) {
        review = {
          ...envelope('review', draft.source ?? 'user'),
          period,
          from,
          answers: { worked: '', heldBack: '', change: '' },
          lever: '',
          completedAt: null,
        };
        state.reviews.push(review);
      }
      Object.assign(review.answers, answers);
      if (lever !== undefined) review.lever = lever;
      if (completed && review.completedAt === null) {
        const at = now();
        review.completedAt = at;
        state.events.push({
          id: createId('event'),
          type: 'review.completed',
          at,
          date: toDayKey(new Date(at)),
          subject: review.id,
          payload: {},
          source: 'user',
        });
      }
      review.updatedAt = now();
      return review;
    });
  },

  async deleteReview(period, from) {
    const address = requireReviewAddressForRead(period, from);
    return updateState((state) => {
      const index = state.reviews.findIndex((r) => r.period === address.period && r.from === address.from);
      if (index === -1) return false;
      state.reviews.splice(index, 1);
      return true;
    });
  },

  async getExperiments() {
    return [...(await readState()).experiments].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  },

  async getExperiment(id) {
    return (await readState()).experiments.find((experiment) => experiment.id === id) ?? null;
  },

  async declareExperiment(input) {
    const draft = /** @type {Record<string, unknown>} */ (requireRecord(input, 'experiment'));
    refuseUnknownFields(draft, EXPERIMENT_DECLARE_FIELDS, 'experiment');
    const change = requireExperimentLine(draft.change, 'change', { required: true });
    const measure = requireExperimentLine(draft.measure, 'measure', { required: false });
    const from = requireExperimentStart(draft.from);
    const to = requireDayKey(draft.to, 'to');
    requireExperimentSpan(from, to);
    const habitIds = requireExperimentHabitIds(draft.habitIds);

    // The overlap is checked inside the write, so two declarations a moment
    // apart cannot both land on the same days (ADR 0011).
    return updateState((state) => {
      refuseExperimentOverlap(state.experiments, { from, to }, null);
      // A challenge's habits (ADR 0098): each one yours and still kept on
      // its first day -- an archived habit would count nothing.
      for (const habitId of habitIds) {
        const habit = state.profile.habits.find((h) => h.id === habitId);
        if (habit === undefined) throw new Error('no habit with id ' + habitId);
        if (!isActiveOn(habit, from)) throw new Error('the habit "' + habit.label + '" is archived: restore it first');
      }
      /** @type {import('../../domain/types.js').Experiment} */
      const experiment = {
        ...envelope('experiment', 'user'),
        change,
        measure,
        from,
        to,
        closedOn: null,
        verdict: null,
        note: '',
      };
      state.experiments.push(experiment);
      state.events.push({
        id: createId('event'),
        type: 'experiment.declared',
        at: experiment.createdAt,
        date: toDayKey(new Date(experiment.createdAt)),
        subject: experiment.id,
        payload: {},
        source: 'user',
      });
      // The experiment and the habits it is measured by land in one write.
      for (const habitId of habitIds) {
        state.links.push({
          id: createId('link'),
          from: experiment.id,
          to: habitId,
          rel: 'measured_by',
          confidence: null,
          createdAt: experiment.createdAt,
          source: 'user',
        });
      }
      return experiment;
    });
  },

  async updateExperiment(id, patch) {
    const draft = /** @type {Record<string, unknown>} */ (requireRecord(patch, 'patch'));
    return updateState((state) => {
      const experiment = state.experiments.find((e) => e.id === id);
      if (experiment === undefined) throw new Error('no experiment with id ' + id);
      const todayKey = today();
      if (experiment.closedOn === null) {
        refuseUnknownFields(draft, EXPERIMENT_OPEN_FIELDS, 'an open experiment');
        /** @type {Record<string, string>} */
        const next = {};
        if (draft.change !== undefined) next.change = requireExperimentLine(draft.change, 'change', { required: true });
        if (draft.measure !== undefined) next.measure = requireExperimentLine(draft.measure, 'measure', { required: false });
        const from = draft.from === undefined ? experiment.from : requireDayKey(draft.from, 'from');
        if (from !== experiment.from) {
          if (experiment.from <= todayKey) throw new Error('an experiment that has started keeps its first day');
          requireExperimentStart(from);
          next.from = from;
        }
        const to = draft.to === undefined ? experiment.to : requireDayKey(draft.to, 'to');
        if (to !== experiment.to) {
          if (to < todayKey) throw new Error('an experiment\'s last day is today or later, received ' + to);
          next.to = to;
        }
        if (next.from !== undefined || next.to !== undefined) {
          requireExperimentSpan(from, to);
          refuseExperimentOverlap(state.experiments, { from, to }, id);
        }
        return applyPatch(experiment, next);
      }
      // Closed: what was tested and for how long is history now; what the
      // review made of it stays correctable, as a review does.
      refuseUnknownFields(draft, EXPERIMENT_CLOSED_FIELDS, 'a closed experiment');
      /** @type {Record<string, string>} */
      const next = {};
      if (draft.verdict !== undefined) next.verdict = requireOneOf(draft.verdict, 'verdict', Object.keys(EXPERIMENT_VERDICTS));
      if (draft.note !== undefined) next.note = requireExperimentNote(draft.note);
      return applyPatch(experiment, next);
    });
  },

  async closeExperiment(id, input) {
    const draft = /** @type {Record<string, unknown>} */ (requireRecord(input, 'closing'));
    refuseUnknownFields(draft, EXPERIMENT_CLOSED_FIELDS, 'a closing');
    const verdict = requireOneOf(draft.verdict, 'verdict', Object.keys(EXPERIMENT_VERDICTS));
    const note = draft.note === undefined ? '' : requireExperimentNote(draft.note);
    return updateState((state) => {
      const experiment = state.experiments.find((e) => e.id === id);
      if (experiment === undefined) throw new Error('no experiment with id ' + id);
      if (experiment.closedOn !== null) throw new Error('this experiment was closed on ' + experiment.closedOn);
      const todayKey = today();
      if (todayKey < experiment.from) {
        throw new Error('an experiment that has not started is not closed: delete it instead');
      }
      const at = now();
      applyPatch(experiment, { closedOn: todayKey, verdict, note });
      state.events.push({
        id: createId('event'),
        type: 'experiment.closed',
        at,
        date: todayKey,
        subject: experiment.id,
        payload: { verdict },
        source: 'user',
      });
      return experiment;
    });
  },

  async deleteExperiment(id) {
    return updateState((state) => {
      const index = state.experiments.findIndex((experiment) => experiment.id === id);
      if (index === -1) return false;
      state.experiments.splice(index, 1);
      state.links = state.links.filter((link) => link.from !== id && link.to !== id);
      return true;
    });
  },

  async getCommitments() {
    return [...(await readState()).commitments].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  },

  async getCommitment(id) {
    return (await readState()).commitments.find((commitment) => commitment.id === id) ?? null;
  },

  async createCommitment(input) {
    const draft = /** @type {Record<string, unknown>} */ (requireRecord(input, 'commitment'));
    refuseUnknownFields(draft, COMMITMENT_CREATE_FIELDS, 'commitment');
    const when = requireCommitmentLine(draft.when, 'when');
    const action = requireCommitmentLine(draft.action, 'action');
    const goalId = requireRefOfType(draft.goalId, 'goalId', ['goal']);

    // The commitment and the link to its goal land in one write: a
    // commitment protecting nothing would never be shown again (ADR 0090).
    return updateState((state) => {
      const goal = state.goals.find((g) => g.id === goalId);
      if (goal === undefined) throw new Error('no goal with id ' + goalId);
      if (goal.done) throw new Error('a done goal needs no commitment: reopen it first');
      /** @type {import('../../domain/types.js').Commitment} */
      const commitment = { ...envelope('commitment', 'user'), when, action, droppedOn: null };
      state.commitments.push(commitment);
      state.links.push({
        id: createId('link'),
        from: commitment.id,
        to: goalId,
        rel: 'protects',
        confidence: null,
        createdAt: commitment.createdAt,
        source: 'user',
      });
      return commitment;
    });
  },

  async updateCommitment(id, patch) {
    const draft = /** @type {Record<string, unknown>} */ (requireRecord(patch, 'patch'));
    refuseUnknownFields(draft, COMMITMENT_EDIT_FIELDS, 'a commitment');
    /** @type {Record<string, string>} */
    const next = {};
    if (draft.when !== undefined) next.when = requireCommitmentLine(draft.when, 'when');
    if (draft.action !== undefined) next.action = requireCommitmentLine(draft.action, 'action');
    return updateState((state) => {
      const commitment = state.commitments.find((c) => c.id === id);
      if (commitment === undefined) throw new Error('no commitment with id ' + id);
      if (commitment.droppedOn !== null) throw new Error('this commitment was dropped on ' + commitment.droppedOn);
      return applyPatch(commitment, next);
    });
  },

  async dropCommitment(id) {
    return updateState((state) => {
      const commitment = state.commitments.find((c) => c.id === id);
      if (commitment === undefined) throw new Error('no commitment with id ' + id);
      if (commitment.droppedOn !== null) throw new Error('this commitment was dropped on ' + commitment.droppedOn);
      return applyPatch(commitment, { droppedOn: today() });
    });
  },

  async deleteCommitment(id) {
    return updateState((state) => {
      const index = state.commitments.findIndex((commitment) => commitment.id === id);
      if (index === -1) return false;
      state.commitments.splice(index, 1);
      state.links = state.links.filter((link) => link.from !== id && link.to !== id);
      return true;
    });
  },

  async getInsights(query) {
    const week = query?.week === undefined ? undefined : requireDayKey(query.week, 'week');
    return (await readState()).insights
      .filter((insight) => week === undefined || insight.week === week)
      .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  },

  async saveInsight(input) {
    const draft = /** @type {Record<string, unknown>} */ (requireRecord(input, 'insight'));
    refuseUnknownFields(draft, INSIGHT_FIELDS, 'insight');
    const week = requireDayKey(draft.week, 'week');
    if (weekDayKeys(week)[0] !== week) throw new Error('week must be a Monday, received ' + week);
    const kind = requireOneOf(draft.kind, 'kind', INSIGHT_KINDS);
    const text = requireText(draft.text, 'text');
    if (text.length > limits.insightTextMaxLength) {
      throw new Error('text must be at most ' + limits.insightTextMaxLength + ' characters, received ' + text.length);
    }
    const cites = requireStringArray(draft.cites, 'cites').map((cite) => cite.trim());
    if (cites.length === 0) throw new Error('an item cites what it rests on: cites is empty');
    if (cites.some((cite) => cite === '' || cite.length > INSIGHT_CITE_MAX_LENGTH)) {
      throw new Error('each cite is a ref of at most ' + INSIGHT_CITE_MAX_LENGTH + ' characters');
    }
    const status = requireOneOf(draft.status, 'status', INSIGHT_STATUSES);

    // The same words for the same week are one item, whatever you did with
    // it last: keeping after discarding changes its status, never doubles it.
    return updateState((state) => {
      const same = state.insights.find((i) => i.week === week && i.text === text);
      if (same !== undefined) return applyPatch(same, { status, kind, cites: [...new Set(cites)] });
      /** @type {import('../../domain/types.js').Insight} */
      const insight = {
        ...envelope('insight', 'derived'),
        week,
        kind: /** @type {any} */ (kind),
        text,
        cites: [...new Set(cites)],
        status: /** @type {any} */ (status),
      };
      state.insights.push(insight);
      return insight;
    });
  },

  async deleteInsight(id) {
    return updateState((state) => {
      const index = state.insights.findIndex((insight) => insight.id === id);
      if (index === -1) return false;
      state.insights.splice(index, 1);
      return true;
    });
  },

  async getWellbeingChecks() {
    return [...(await readState()).wellbeing].sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));
  },

  async saveWellbeingCheck(input) {
    const draft = /** @type {Record<string, unknown>} */ (requireRecord(input, 'wellbeing check'));
    refuseUnknownFields(draft, ['month', 'answers'], 'wellbeing check');
    if (!isMonthKey(draft.month)) throw new Error('month must be YYYY-MM, received ' + JSON.stringify(draft.month));
    const month = /** @type {string} */ (draft.month);
    if (month > monthOf(today())) throw new Error('a month that has not started is not answered for');
    const answers = draft.answers;
    const count = WELLBEING_SCALE.items.length;
    if (!Array.isArray(answers) || answers.length !== count || !answers.every((a) => Number.isInteger(a) && a >= 0 && a <= 5)) {
      throw new Error('answers must be ' + count + ' whole numbers from 0 to 5, received ' + JSON.stringify(answers));
    }
    // One per month: answering again corrects it (ADR 0092).
    return updateState((state) => {
      const existing = state.wellbeing.find((check) => check.month === month);
      if (existing !== undefined) return applyPatch(existing, { answers: [...answers] });
      /** @type {import('../../domain/types.js').WellbeingCheck} */
      const check = { ...envelope('wellbeing', 'user'), month, answers: [...answers] };
      state.wellbeing.push(check);
      return check;
    });
  },

  async deleteWellbeingCheck(month) {
    return updateState((state) => {
      const index = state.wellbeing.findIndex((check) => check.month === month);
      if (index === -1) return false;
      state.wellbeing.splice(index, 1);
      return true;
    });
  },

  async getReadingSessions() {
    return [...(await readState()).readingSessions].sort((a, b) => (a.startedAt < b.startedAt ? -1 : a.startedAt > b.startedAt ? 1 : 0));
  },

  async upsertReadingSessionsByOrigin(inputs) {
    if (!Array.isArray(inputs)) throw new Error('reading sessions must be a list');
    // Everything is checked before anything is written.
    const drafts = inputs.map(requireReadingSession);
    return updateState((state) => {
      const key = (/** @type {{ source: string, externalId: string }} */ origin) => origin.source + '\0' + origin.externalId;
      const known = new Map(state.readingSessions.map((session) => [key(session.origin), session]));
      const counts = { created: 0, updated: 0, unchanged: 0 };
      for (const draft of drafts) {
        const existing = known.get(key(draft.origin));
        if (existing === undefined) {
          const session = { ...envelope('reading', 'integration'), ...draft };
          state.readingSessions.push(session);
          known.set(key(draft.origin), session);
          counts.created += 1;
        } else if (existing.startedAt === draft.startedAt && existing.seconds === draft.seconds && existing.book === draft.book) {
          counts.unchanged += 1;
        } else {
          applyPatch(existing, draft);
          counts.updated += 1;
        }
      }
      return counts;
    });
  },

  async getVoiceNotes() {
    return [...(await readState()).voiceNotes].sort((a, b) => (a.saidAt < b.saidAt ? -1 : a.saidAt > b.saidAt ? 1 : 0));
  },

  async getVoiceNote(id) {
    return (await readState()).voiceNotes.find((note) => note.id === id) ?? null;
  },

  async keepVoiceNote(input) {
    const draft = requireRecord(input, 'voice note');
    refuseUnknownFields(draft, ['file', 'mediaType', 'origin', 'clientId', 'saidAt'], 'voice note');
    // A path under the voice folder, in the shape the keeper writes: never
    // `..`, never absolute, so a record cannot point at another file.
    if (typeof draft.file !== 'string' || !VOICE_FILE_SHAPE.test(draft.file)) {
      throw new Error('file must be YYYY/YYYY-MM-DD/<name>.<ext>, received ' + JSON.stringify(draft.file));
    }
    const file = draft.file;
    const mediaType = requireOneOf(draft.mediaType, 'mediaType', Object.keys(VOICE_AUDIO_TYPES));
    const origin = requireOneOf(draft.origin, 'origin', CAPTURE_ORIGINS);
    const clientId = optionalClientId(draft.clientId);
    const saidAt = requireNullableInstant(draft.saidAt ?? null, 'saidAt');
    if (saidAt === null) throw new Error('saidAt is required');
    return updateState((state) => {
      if (clientId !== null) {
        const earlier = state.voiceNotes.find((note) => note.origin === origin && note.clientId === clientId);
        if (earlier !== undefined) return { note: earlier, created: false };
      }
      /** @type {import('../../domain/types.js').VoiceNote} */
      const note = { ...envelope('voice', 'user'), file, mediaType, origin, clientId, saidAt, filedAt: null, failure: null };
      state.voiceNotes.push(note);
      return { note, created: true };
    });
  },

  async updateVoiceNote(id, patch) {
    const draft = requireRecord(patch, 'voice note patch');
    refuseUnknownFields(draft, ['filedAt', 'failure'], 'voice note patch');
    /** @type {{ filedAt?: string | null, failure?: string | null }} */
    const changes = {};
    if ('filedAt' in draft) changes.filedAt = requireNullableInstant(draft.filedAt, 'filedAt');
    if ('failure' in draft) {
      if (draft.failure !== null && typeof draft.failure !== 'string') throw new Error('failure must be text or null');
      changes.failure = draft.failure === null ? null : String(draft.failure).slice(0, 500);
    }
    return updateState((state) => {
      const note = state.voiceNotes.find((entry) => entry.id === id);
      if (note === undefined) throw new Error('no voice note with id ' + id);
      return applyPatch(note, changes);
    });
  },

  async createActionRecord(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const name = requireText(draft.name, 'name');
    const params = asStoredJson(requireRecord(draft.params, 'params'), 'params');
    const day = requireDayKey(draft.day, 'day');
    const origin = requireActionOrigin(draft.origin);
    const recordRef = draft.recordRef === null || draft.recordRef === undefined ? null : requireRef(draft.recordRef, 'recordRef');
    const before = asStoredJson(draft.before, 'before');
    const status = requireOneOf(draft.status, 'status', ACTION_CREATE_STATUSES);
    // A failed action says why; a done one has nothing to say.
    const error = status === 'failed' ? requireText(draft.error, 'error') : null;
    if (status !== 'failed' && draft.error !== null && draft.error !== undefined) {
      throw new Error('a ' + status + ' action carries no error, received ' + JSON.stringify(draft.error));
    }
    if (status === 'proposed' && recordRef !== null) throw new Error('a proposal has written nothing yet, received recordRef ' + recordRef);
    const text = requireText(draft.text, 'text');

    return updateState((state) => {
      /** @type {import('../../domain/types.js').ActionRecord} */
      const record = {
        ...envelope('action', draft.source),
        name,
        params,
        day,
        origin,
        recordRef,
        before,
        status: /** @type {'done' | 'failed' | 'proposed'} */ (status),
        error,
        text,
      };
      state.actions.push(record);
      return record;
    });
  },

  async updateActionRecord(id, patch) {
    const validated = validatePatch(/** @type {Record<string, unknown>} */ (patch), ACTION_PATCH_FIELDS);
    return updateState((state) => {
      const record = requireById(state.actions, id, 'action');
      // Checked inside the write (ADR 0011): two undos a moment apart mark
      // the record once, and the second is refused; so are two accepts.
      if ('status' in validated) {
        const allowed = ACTION_STATUS_MOVES[record.status] ?? [];
        if (!allowed.includes(/** @type {string} */ (validated.status))) {
          if (record.status === 'undone') throw new Error('this action is already undone');
          if (record.status === 'discarded') throw new Error('this proposal is already discarded');
          if (record.status === 'done' && validated.status === 'done') throw new Error('this proposal is already accepted');
          throw new Error('an action ' + record.status + ' cannot become ' + validated.status);
        }
      }
      if (('params' in validated || 'recordRef' in validated || 'before' in validated) && !(record.status === 'proposed' && validated.status === 'done')) {
        throw new Error('what an action wrote is set only when its proposal is accepted');
      }
      return applyPatch(record, validated);
    });
  },

  async getActionRecord(id) {
    return (await readState()).actions.find((record) => record.id === id) ?? null;
  },

  async getActionRecords(options) {
    const day = options?.day === undefined ? undefined : requireDayKey(options.day, 'day');
    const origin = options?.origin;
    const records = (await readState()).actions.filter((record) => {
      if (day !== undefined && record.day !== day) return false;
      if (origin !== undefined) {
        if (record.origin.type !== origin.type) return false;
        if (origin.id !== undefined && record.origin.id !== origin.id) return false;
      }
      return true;
    });
    return mostRecent(records, options);
  },

  async getLinks(query) {
    const state = await readState();
    return state.links.filter((link) => {
      if (query?.from !== undefined && link.from !== query.from) return false;
      if (query?.to !== undefined && link.to !== query.to) return false;
      if (query?.rel !== undefined && link.rel !== query.rel) return false;
      return true;
    });
  },

  async createLink(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const from = requireRef(draft.from, 'from');
    const to = requireRef(draft.to, 'to');
    const rel = requireOneOf(draft.rel, 'rel', LINK_RELS, 'about');
    if (from === to) throw new Error('a link cannot join an entity to itself');

    if (rel === 'protects') {
      throw new Error('a commitment\'s goal is linked when the commitment is made (createCommitment)');
    }
    if (rel === 'measured_by') {
      throw new Error('an experiment\'s habits are linked when the experiment is declared (declareExperiment)');
    }
    if (rel === 'refund_of') {
      requireRefOfType(from, 'from', ['transaction']);
      requireRefOfType(to, 'to', ['transaction']);
    }

    return updateState((state) => {
      // Links are a set, not a bag: relating the same two things twice with
      // the same rel is the same fact, not two facts.
      const existing = state.links.find(
        (link) => link.from === from && link.to === to && link.rel === rel
      );
      if (existing) return existing;

      // A refund and its purchase (ADR 0055): one purchase per refund, and
      // only a pair the rule allows -- checked here, where every caller
      // meets it, a script's createLink included.
      if (rel === 'refund_of') {
        if (state.links.some((link) => link.rel === 'refund_of' && link.from === from)) {
          throw new Error('this movement is already the refund of another purchase: unpair it first');
        }
        const refusal = pairRefusal(from, to, state);
        if (refusal !== null) throw new Error(refusal);
      }

      /** @type {import('../../domain/types.js').Link} */
      const link = {
        id: createId('link'),
        from,
        to,
        rel,
        confidence:
          typeof draft.confidence === 'number' ? draft.confidence : null,
        createdAt: now(),
        source: /** @type {any} */ (requireOneOf(draft.source, 'source', SOURCE_KINDS, 'user')),
      };
      state.links.push(link);
      return link;
    });
  },

  async deleteLink(id) {
    await updateState((state) => {
      const index = state.links.findIndex((link) => link.id === id);
      if (index === -1) throw new Error('no link with id ' + id);
      state.links.splice(index, 1);
      return undefined;
    });
  },

  async deleteLinksFor(ref) {
    await updateState((state) => {
      state.links = state.links.filter((link) => link.from !== ref && link.to !== ref);
      return undefined;
    });
  },

  async getCaptures(options) {
    return mostRecent((await readState()).captures, options);
  },

  async getCapture(id) {
    return (await readState()).captures.find((capture) => capture.id === id) ?? null;
  },

  async findCaptureByClientId(origin, clientId) {
    return captureWithClientId((await readState()).captures, origin, clientId) ?? null;
  },

  async createCapture(input) {
    return (await jsonAdapter.createCaptureOnce(input)).capture;
  },

  async createCaptureOnce(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const text = requireText(draft.text, 'text');
    // Validated against the canonical list, never against the model's
    // judgement: a destination nobody defined would produce an orphan record.
    const destination = requireOneOf(draft.destination, 'destination', DESTINATIONS, 'memory');
    // How the destination was decided, or `unclassified` for a sentence saved
    // before the classifier runs (ADR 0037). A silent fallback is a lie.
    const route = requireOneOf(draft.route, 'route', CAPTURE_ROUTES, 'rules');
    const origin = requireOneOf(draft.origin, 'origin', CAPTURE_ORIGINS, 'bar');

    // When the sentence was said (ADR 0033). The route has already decided
    // what a client may claim; the store only insists on an instant.
    const saidAt = draft.saidAt === undefined ? null : requireNullableInstant(draft.saidAt, 'saidAt');

    // A client's own id for the sentence, so a resend is filed once. Checked
    // inside the write below, never before it (ADR 0011).
    const clientId = optionalClientId(draft.clientId);

    return updateState((state) => {
      if (clientId !== null) {
        const existing = captureWithClientId(state.captures, origin, clientId);
        if (existing !== undefined) return { capture: existing, created: false };
      }
      const written = envelope('capture', draft.source ?? 'capture');
      /** @type {import('../../domain/types.js').Capture} */
      const capture = {
        ...written,
        saidAt: saidAt ?? written.createdAt,
        text,
        origin,
        ...(clientId === null ? {} : { clientId }),
        destination,
        route: /** @type {any} */ (route),
      };
      state.captures.push(capture);
      return { capture, created: true };
    });
  },

  async updateCapture(id, patch) {
    const validated = validatePatch(/** @type {Record<string, unknown>} */ (patch), CAPTURE_PATCH_FIELDS);
    return updateState((state) => {
      const capture = requireById(state.captures, id, 'capture');
      // The route is written once, when the classifier answers: after that it
      // is a historical fact (ADR-0013), and a correction leaves it alone.
      // Checked inside the write, so two answers cannot both land.
      if (validated.route !== undefined && capture.route !== 'unclassified') {
        throw new Error('this capture already has a route, ' + capture.route + ', and a route is written once');
      }
      return applyPatch(capture, validated);
    });
  },

  async deleteCapture(id) {
    await updateState((state) => {
      const index = state.captures.findIndex((capture) => capture.id === id);
      if (index === -1) throw new Error('no capture with id ' + id);
      state.captures.splice(index, 1);
      state.links = state.links.filter((link) => link.from !== id && link.to !== id);
      return undefined;
    });
  },

  async getMemoryEntries(options) {
    const state = await readState();
    const filtered =
      options?.type === undefined
        ? state.memory
        : state.memory.filter((entry) => entry.type === options.type);
    return mostRecent(filtered, options);
  },

  async createMemoryEntry(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const content = requireText(draft.content, 'content');
    const type = requireOneOf(draft.type, 'type', MEMORY_TYPES, 'fact');
    const source = requireOneOf(draft.source, 'source', SOURCE_KINDS, 'user');
    // A memory the system extracted must be able to say where it came from.
    // Without this rule the archive fills with confident claims that nothing
    // backs, which is exactly how a memory starts inventing.
    const derivedFrom = draft.derivedFrom;
    if (source !== 'user' && source !== 'seed' && derivedFrom === undefined) {
      throw new Error(
        'a memory with source "' + source + '" must carry derivedFrom, a reference to its origin'
      );
    }
    if (derivedFrom !== undefined) requireRef(derivedFrom, 'derivedFrom');

    return updateState((state) => {
      /** @type {import('../../domain/types.js').MemoryEntry} */
      const entry = {
        ...envelope('memory', source),
        type: /** @type {any} */ (type),
        content,
        confidence: typeof draft.confidence === 'number' ? draft.confidence : 1,
        tags: Array.isArray(draft.tags) ? draft.tags.map(String) : [],
        validFrom:
          draft.validFrom === undefined || draft.validFrom === null
            ? null
            : requireDayKey(draft.validFrom, 'validFrom'),
        validUntil:
          draft.validUntil === undefined || draft.validUntil === null
            ? null
            : requireDayKey(draft.validUntil, 'validUntil'),
        embedding: null,
      };
      state.memory.push(entry);

      if (typeof derivedFrom === 'string') {
        state.links.push({
          id: createId('link'),
          from: entry.id,
          to: derivedFrom,
          rel: 'derived_from',
          confidence: null,
          createdAt: now(),
          source: /** @type {any} */ (source),
        });
      }
      return entry;
    });
  },

  async updateMemoryEntry(id, patch) {
    const validated = validatePatch(/** @type {Record<string, unknown>} */ (patch), MEMORY_PATCH_FIELDS);
    return updateState((state) =>
      applyPatch(requireById(state.memory, id, 'memory entry'), validated)
    );
  },

  async deleteMemoryEntry(id) {
    await updateState((state) => {
      const index = state.memory.findIndex((entry) => entry.id === id);
      if (index === -1) throw new Error('no memory entry with id ' + id);
      state.memory.splice(index, 1);
      // Deleting a memory never touches the journal entry it came from: the
      // writing is the primary record, the memory was only a reading of it.
      state.links = state.links.filter((link) => link.from !== id && link.to !== id);
      return undefined;
    });
  },

  async search(query, options) {
    const terms = parseQuery(query);
    if (terms.length === 0) return [];
    const limit = options?.limit ?? limits.searchResults;
    if (!Number.isInteger(limit) || limit < 1) throw new Error('limit must be a positive integer');
    const indexed = await searchIds(terms);
    const state = await readState();
    const found = indexed === null ? null : new Set(indexed.map((hit) => hit.kind + '\u0000' + hit.id));
    /** @type {import('../../domain/search.js').SearchHit[]} */
    const hits = [];
    for (const kind of SEARCH_KINDS) {
      for (const record of /** @type {any[]} */ (state[kind])) {
        if (typeof record?.id !== 'string') continue;
        const said = searchableText(kind, record);
        if (said === '') continue;
        const match = found === null ? matchesTerms(said, terms) : found.has(kind + '\u0000' + record.id);
        if (match) hits.push({ kind, id: record.id, day: dayOfRecord(kind, record), text: said });
      }
    }
    return hits.sort(compareHits).slice(0, limit);
  },

  async getJournalEntries(from, to) {
    requireDayKey(from, 'from');
    requireDayKey(to, 'to');
    const state = await readState();
    return state.journal
      .filter((entry) => entry.date >= from && entry.date <= to)
      .sort((left, right) => left.saidAt.localeCompare(right.saidAt));
  },

  async getJournalEntry(id) {
    return (await readState()).journal.find((entry) => entry.id === id) ?? null;
  },

  async createJournalEntry(input) {
    return (await jsonAdapter.createJournalEntryOnce(input)).entry;
  },

  async findJournalEntryByClientId(clientId) {
    return (await readState()).journal.find((entry) => entry.clientId === clientId) ?? null;
  },

  async createJournalEntryOnce(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const text = requireText(draft.text, 'text');
    // When it was said (ADR 0033). The route has decided what a client may
    // claim; the store only insists on an instant. When both a `date` and a
    // `saidAt` come, `saidAt` wins and `date` is ignored: a sentence is never
    // refused for saying too much (rule 2). The day is that instant's
    // day in the user's timezone, so an entry said at 23:50 and delivered the
    // next morning stays on the evening it belongs to.
    const saidAt = draft.saidAt === undefined || draft.saidAt === null
      ? null
      : requireNullableInstant(draft.saidAt, 'saidAt');
    const date = saidAt !== null
      ? toDayKey(new Date(saidAt))
      : draft.date === undefined
        ? toDayKey(new Date())
        : requireJournalDay(draft.date);
    const clientId = optionalClientId(draft.clientId);

    return updateState((state) => {
      // Checked inside the write, never before it (ADR 0011).
      if (clientId !== null) {
        const existing = state.journal.find((e) => e.clientId === clientId);
        if (existing !== undefined) return { entry: existing, created: false };
      }
      const written = envelope('journal', draft.source ?? 'user');
      /** @type {import('../../domain/types.js').JournalEntry} */
      const entry = {
        ...written,
        saidAt: saidAt ?? written.createdAt,
        date,
        text,
        tags: Array.isArray(draft.tags) ? draft.tags.map(String) : [],
        ...(clientId === null ? {} : { clientId }),
      };
      // Several entries a day are allowed on purpose: a morning thought and
      // an evening one are two things, not a document to be merged.
      state.journal.push(entry);
      return { entry, created: true };
    });
  },

  async updateJournalEntry(id, patch) {
    const validated = validatePatch(/** @type {Record<string, unknown>} */ (patch), JOURNAL_PATCH_FIELDS);
    return updateState((state) => {
      const entry = requireById(state.journal, id, 'journal entry');
      // A memory quotes its entry, and is valid from its day: while one is
      // drawn from it, the text and the day stay as they are (ADR 0027).
      if (('text' in validated || 'date' in validated) && memoriesDrawnFrom(state, id).length > 0) {
        throw new Error('a memory is drawn from this entry: delete the memory before correcting the entry');
      }
      return applyPatch(entry, validated);
    });
  },

  async deleteJournalEntry(id) {
    await updateState((state) => {
      const index = state.journal.findIndex((entry) => entry.id === id);
      if (index === -1) throw new Error('no journal entry with id ' + id);
      state.journal.splice(index, 1);
      // A reading does not outlive what it read (ADR 0027): the memories
      // drawn from the entry go with it, in the same write, so none is ever
      // left claiming a journal origin that no longer exists.
      const drawn = new Set(memoriesDrawnFrom(state, id));
      state.memory = state.memory.filter((entry) => !drawn.has(entry.id));
      state.links = state.links.filter(
        (link) => link.from !== id && link.to !== id && !drawn.has(link.from) && !drawn.has(link.to)
      );
      return undefined;
    });
  },

  async createMemoryFromJournalEntry(entryId, proposal) {
    const type = requireOneOf(proposal.type, 'type', MEMORY_TYPES);
    const content = requireText(proposal.content, 'content');
    const seenUpdatedAt = requireString(proposal.updatedAt, 'updatedAt');

    return updateState((state) => {
      const entry = requireById(state.journal, entryId, 'journal entry');
      // A proposal is a reading of the entry as it was read. If the entry
      // changed since -- in another tab, say -- the reading may quote text
      // it no longer says, so it is refused rather than written (ADR 0027).
      if (entry.updatedAt !== seenUpdatedAt) {
        throw new Error('this entry has changed since it was read: ask again what is worth remembering');
      }
      /** @type {import('../../domain/types.js').MemoryEntry} */
      const memory = {
        ...envelope('memory', 'journal'),
        type: /** @type {any} */ (type),
        content,
        // You vouched for it: below 1 is a claim nobody confirmed.
        confidence: 1,
        tags: [],
        // The one thing known about when it became true.
        validFrom: entry.date,
        validUntil: null,
        embedding: null,
      };
      state.memory.push(memory);
      state.links.push({
        id: createId('link'),
        from: memory.id,
        to: entry.id,
        rel: 'derived_from',
        confidence: null,
        createdAt: memory.createdAt,
        source: 'journal',
      });
      return memory;
    });
  },

  async getEvents(options) {
    const state = await readState();
    const filtered = state.events.filter((event) => {
      if (options?.from !== undefined && event.date < options.from) return false;
      if (options?.to !== undefined && event.date > options.to) return false;
      return true;
    });
    return mostRecent(filtered, options);
  },

  async recordEvent(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const type = requireOneOf(draft.type, 'type', EVENT_TYPES, 'task.created');
    const at = typeof draft.at === 'string' ? draft.at : now();
    if (draft.subject !== undefined && draft.subject !== null) {
      requireRef(draft.subject, 'subject');
    }

    return updateState((state) => {
      /** @type {import('../../domain/types.js').Event} */
      const event = {
        id: createId('event'),
        type,
        at,
        // The day key is stored so the timeline can be queried by day without
        // every reader re-deriving it -- and re-deriving it in the wrong zone.
        date: draft.date === undefined
          ? toDayKey(new Date(at))
          : requireDayKey(draft.date, 'date'),
        subject: typeof draft.subject === 'string' ? draft.subject : null,
        payload: typeof draft.payload === 'object' && draft.payload !== null
          ? /** @type {Record<string, unknown>} */ (draft.payload)
          : {},
        source: /** @type {any} */ (requireOneOf(draft.source, 'source', SOURCE_KINDS, 'user')),
      };
      state.events.push(event);
      return event;
    });
  },

  async getDailyLog(dayKey) {
    requireDayKey(dayKey, 'dayKey');
    const state = await readState();
    return readDailyLog(state.dailyLogs[dayKey], dayKey);
  },

  async updateDailyLog(dayKey, patch) {
    requireDayKey(dayKey, 'dayKey');
    const validated = validatePatch(/** @type {Record<string, unknown>} */ (patch), DAILY_LOG_PATCH_FIELDS);
    return updateState((state) => {
      const existing = readDailyLog(state.dailyLogs[dayKey], dayKey);
      if (validated.habits !== undefined) refuseCountedValues(existing, /** @type {Record<string, unknown>} */ (validated.habits), state.profile.habits);
      const merged = { ...existing, ...validated, date: dayKey };
      merged.skips = skipsStillOpen(merged, state.profile.habits);
      state.dailyLogs[dayKey] = merged;
      return merged;
    });
  },

  async getDailyLogs(from, to) {
    requireDayKey(from, 'from');
    requireDayKey(to, 'to');
    const state = await readState();
    // Days with no entry come back empty rather than missing, so callers can
    // tell "nothing recorded" from "outside the window". The health averages
    // depend on that distinction: an unrecorded day is not a zero.
    return dayKeyRange(from, to).map((key) => readDailyLog(state.dailyLogs[key], key));
  },

  async getLoggedDays() {
    return Object.keys((await readState()).dailyLogs).sort();
  },

  async createMeal(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const dayKey = requireDayKey(draft.date, 'date');
    if (dayKey > today()) throw new Error('date must not be in the future, received ' + JSON.stringify(draft.date));
    const at = now();
    /** @type {import('../../domain/types.js').Meal} */
    const meal = {
      id: createId('meal'),
      time: requireNullableTimeString(draft.time, 'time'),
      name: requireText(draft.name, 'name'),
      calories: requireNullableCount(draft.calories ?? null, 'calories'),
      protein: requireNullableCount(draft.protein ?? null, 'protein'),
      carbs: requireNullableCount(draft.carbs ?? null, 'carbs'),
      fat: requireNullableCount(draft.fat ?? null, 'fat'),
      estimated: draft.estimated === undefined ? false : requireBoolean(draft.estimated, 'estimated'),
      createdAt: at,
      updatedAt: at,
    };

    return updateState((state) => {
      const log = readDailyLog(state.dailyLogs[dayKey], dayKey);
      log.meals = [...log.meals, meal];
      state.dailyLogs[dayKey] = log;
      return meal;
    });
  },

  async getMeal(id) {
    const state = await readState();
    for (const log of Object.values(state.dailyLogs)) {
      const meal = log.meals.find((entry) => entry.id === id);
      if (meal !== undefined) return meal;
    }
    return null;
  },

  async updateMeal(id, patch) {
    const validated = validatePatch(/** @type {Record<string, unknown>} */ (patch), MEAL_PATCH_FIELDS);

    return updateState((state) => {
      const meal = Object.values(state.dailyLogs).flatMap((log) => log.meals).find((entry) => entry.id === id);
      if (meal === undefined) throw new Error('no meal with id ' + id);
      const next = { ...meal, ...validated };
      // Calories are their own number (ADR 0019). A macro change recomputes
      // them with the formula -- when all three macros are known, since the
      // formula has no answer otherwise -- unless calories came in the same
      // edit; a calories change alone leaves the macros as they were.
      if (['protein', 'carbs', 'fat'].some((key) => key in validated) && !('calories' in validated)) {
        const { protein, carbs, fat } = next;
        if (protein !== null && carbs !== null && fat !== null) {
          next.calories = caloriesFromMacros({ protein, carbs, fat });
        }
      }
      // Any hand correction makes the numbers yours, not the model's.
      return applyPatch(meal, { ...next, estimated: false });
    });
  },

  async deleteMeal(id) {
    await updateState((state) => {
      const log = Object.values(state.dailyLogs).find((entry) => entry.meals.some((meal) => meal.id === id));
      if (log === undefined) throw new Error('no meal with id ' + id);
      log.meals = log.meals.filter((meal) => meal.id !== id);
      state.links = state.links.filter((link) => link.from !== id && link.to !== id);
      return undefined;
    });
  },

  async createMeasurement(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const dayKey = requireDayKey(draft.date, 'date');
    if (dayKey > today()) throw new Error('date must not be in the future, received ' + JSON.stringify(draft.date));
    const metric = requireOneOf(draft.metric, 'metric', Object.keys(MEASUREMENT_METRICS));
    const value = requireNumber(draft.value, 'value');
    if (!Number.isFinite(value) || value <= 0) throw new Error('value must be a positive number, received ' + JSON.stringify(value));
    const at = now();
    /** @type {import('../../domain/types.js').Measurement} */
    const measurement = {
      id: createId('measurement'),
      metric,
      value,
      unit: MEASUREMENT_METRICS[metric],
      recordedAt: requireNullableInstant(draft.recordedAt ?? null, 'recordedAt'),
      createdAt: at,
      updatedAt: at,
    };

    return updateState((state) => {
      const log = readDailyLog(state.dailyLogs[dayKey], dayKey);
      log.measurements = [...log.measurements, measurement];
      state.dailyLogs[dayKey] = log;
      return measurement;
    });
  },

  async getMeasurement(id) {
    const state = await readState();
    for (const log of Object.values(state.dailyLogs)) {
      const measurement = log.measurements.find((entry) => entry.id === id);
      if (measurement !== undefined) return measurement;
    }
    return null;
  },

  async deleteMeasurement(id) {
    await updateState((state) => {
      const log = Object.values(state.dailyLogs).find((entry) => entry.measurements.some((m) => m.id === id));
      if (log === undefined) throw new Error('no measurement with id ' + id);
      log.measurements = log.measurements.filter((m) => m.id !== id);
      state.links = state.links.filter((link) => link.from !== id && link.to !== id);
      return undefined;
    });
  },

  async logHabitValue({ date, habitId, value }) {
    const dayKey = requireDayKey(date, 'date');
    if (dayKey > today()) throw new Error('date must not be in the future, received ' + JSON.stringify(date));

    return updateState((state) => {
      const habit = requireById(state.profile.habits, habitId, 'habit');
      // Its day is derived from the time (ADR 0039): a tick would be a
      // second answer the time could contradict.
      const area = countedFromArea(habit);
      if (area !== null) throw new Error(countedFromRefusal({ label: habit.label, countedFrom: area }));
      if (!isActiveOn(habit, dayKey)) {
        throw new Error('habit ' + habitId + ' was not active on ' + dayKey);
      }
      const validValue = requireHabitValue(habit, value);

      const log = readDailyLog(state.dailyLogs[dayKey], dayKey);
      const previousValue = /** @type {boolean | number | undefined} */ (log.habits[habitId]);
      log.habits = { ...log.habits, [habitId]: validValue };
      // A day kept has no reason not to be (ADR 0037).
      log.skips = skipsStillOpen(log, [habit]);
      state.dailyLogs[dayKey] = log;

      // Written inside the same transaction that reads the previous value,
      // so a concurrent write on another habit can never make this fire (or
      // not fire) based on a stale read.
      if (justCompleted(habit, dayKey, previousValue, validValue)) {
        state.events.push({
          id: createId('event'),
          type: 'habit.ticked',
          at: now(),
          date: dayKey,
          subject: habitId,
          payload: {},
          source: 'user',
        });
      }

      return log;
    });
  },

  async clearHabitValue(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const dayKey = requireDayKey(draft.date, 'date');
    if (dayKey > today()) throw new Error('date must not be in the future, received ' + JSON.stringify(draft.date));
    const habitId = typeof draft.habitId === 'string' ? draft.habitId : '';

    return updateState((state) => {
      requireById(state.profile.habits, habitId, 'habit');
      const log = readDailyLog(state.dailyLogs[dayKey], dayKey);
      // Nothing to clear writes nothing, so a day is never created by it.
      if (!Object.hasOwn(log.habits, habitId)) return log;
      const { [habitId]: _cleared, ...rest } = log.habits;
      log.habits = rest;
      // No value is "not recorded", which is not "not done" (docs/spec.md):
      // the reason, if any, stays -- it was given for a day not kept, and the
      // day is still not kept. A correction, so no event.
      state.dailyLogs[dayKey] = log;
      return log;
    });
  },

  async setHabitSkip(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const dayKey = requireDayKey(draft.date, 'date');
    if (dayKey > today()) throw new Error('date must not be in the future, received ' + JSON.stringify(draft.date));
    const reason = draft.reason;
    if (reason !== null && !isHabitSkipReason(reason)) {
      throw new Error(
        'reason must be one of ' + HABIT_SKIP_REASON_KEYS.join(', ') + ' or null, received ' + JSON.stringify(reason)
      );
    }
    const habitId = typeof draft.habitId === 'string' ? draft.habitId : '';

    return updateState((state) => {
      const habit = requireById(state.profile.habits, habitId, 'habit');
      const log = readDailyLog(state.dailyLogs[dayKey], dayKey);

      if (reason === null) {
        // Clearing is always allowed, whatever the day has become since: a
        // reason that no longer applies must be able to go. Nothing to clear
        // writes nothing, so a day is never created by it.
        if (!Object.hasOwn(log.skips, habitId)) return log;
        const { [habitId]: _cleared, ...rest } = log.skips;
        log.skips = rest;
      } else {
        // Period-aware (ADR 0029): scheduled under the period that day had.
        if (!isScheduledOn(habit, dayKey)) {
          throw new Error('habit ' + habitId + ' was not scheduled on ' + dayKey + ': only a scheduled day is skipped');
        }
        if (!takesSkipReason(habit, dayKey, habitValueOn(habit, log))) {
          throw new Error('habit ' + habitId + ' was kept on ' + dayKey + ': a day kept has no skip reason');
        }
        log.skips = { ...log.skips, [habitId]: reason };
      }

      // A reason is a reading of the day, like its mood: no event (ADR 0035).
      state.dailyLogs[dayKey] = log;
      return log;
    });
  },

  async setDayMood(input) {
    return setDayReading(input, 'mood');
  },

  async setDayEnergy(input) {
    return setDayReading(input, 'energy');
  },

  async setDayTime(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const dayKey = requireTimeDay(draft.date);
    const area = draft.area;
    if (!isTimeArea(area)) {
      throw new Error('area must be one of ' + TIME_AREA_KEYS.join(', ') + ', received ' + JSON.stringify(area));
    }
    const minutes = draft.minutes;
    if (!isTimeMinutes(minutes)) {
      throw new Error(
        'minutes must be a multiple of ' + limits.timeStepMinutes + ' from 0 to ' + limits.timeAreaMaxMinutes +
          ', received ' + JSON.stringify(minutes)
      );
    }

    // Absolute, so a retry never doubles the minutes. Zero removes the area
    // and leaves the day declared: "nothing here" is still an answer.
    return changeDayTime(dayKey, (time) => {
      const next = { ...(time ?? {}) };
      if (minutes === 0) delete next[area];
      else next[area] = minutes;
      return next;
    });
  },

  async declareNoTime(input) {
    const dayKey = requireTimeDay(/** @type {Record<string, unknown>} */ (input).date);
    // Only a day not declared yet: declared minutes are never wiped by it.
    return changeDayTime(dayKey, (time) => time ?? {});
  },

  async clearDayTime(input) {
    const dayKey = requireTimeDay(/** @type {Record<string, unknown>} */ (input).date);
    return changeDayTime(dayKey, () => null);
  },

  async getAccounts() {
    return (await readState()).accounts;
  },

  async getAccount(id) {
    return (await readState()).accounts.find((account) => account.id === id) ?? null;
  },

  async createAccount(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const name = requireText(draft.name, 'name');
    const kind = requireOneOf(draft.kind, 'kind', ACCOUNT_KINDS, 'cash');
    const valuation = requireOneOf(draft.valuation, 'valuation', ACCOUNT_VALUATIONS, 'balance');
    requireValuationForKind(kind, valuation);
    const taxClass = requireOneOf(draft.taxClass, 'taxClass', TAX_CLASSES, 'standard');
    requireTaxClassForKind(kind, taxClass);
    const currency = requireCurrency(draft.currency);

    return updateState((state) => {
      /** @type {import('../../domain/types.js').FinanceAccount} */
      const account = {
        ...envelope('account', draft.source),
        name,
        kind: /** @type {any} */ (kind),
        currency,
        origin: requireOrigin(draft.origin),
        archivedOn: null,
        valuation: /** @type {any} */ (valuation),
        taxClass: /** @type {any} */ (taxClass),
      };
      state.accounts.push(account);
      return account;
    });
  },

  async updateAccount(id, patch) {
    const { archived, ...fields } = validatePatch(/** @type {Record<string, unknown>} */ (patch), ACCOUNT_PATCH_FIELDS);
    return updateState((state) => {
      const account = requireById(state.accounts, id, 'account');
      const kind = /** @type {string} */ (fields.kind ?? account.kind);
      const valuation = /** @type {string} */ (fields.valuation ?? account.valuation);
      requireValuationForKind(kind, valuation);
      // Read with the kind, so a kind change is checked against it too.
      requireTaxClassForKind(kind, /** @type {string} */ (fields.taxClass ?? account.taxClass ?? 'standard'));
      if (valuation !== account.valuation && hasFinanceData(state, id)) {
        throw new Error('the valuation of an account is fixed once it has a balance, a trade, a price or a transaction');
      }
      // The kind decides what the sign of a balance and of a movement means
      // -- an overdraft would become a negative debt -- so it is fixed the
      // same way.
      if (kind !== account.kind && hasFinanceData(state, id)) {
        throw new Error('the kind of an account is fixed once it has a balance, a trade, a price or a transaction');
      }
      /** @type {Record<string, unknown>} */
      const changes = { ...fields };
      // Archiving records the day; archiving again keeps the first one, so
      // the days the account counted stay the days it was open.
      if (archived === true && account.archivedOn === null) {
        changes.archivedOn = today();
        // Nothing moves on an account after the day it was archived (ADR
        // 0023), so a transaction already dated later is refused here too.
        const later = state.transactions.find(
          (row) => touchesAccount(row, id) && row.date > /** @type {string} */ (changes.archivedOn)
        );
        if (later !== undefined) {
          throw new Error('this account has money moving on ' + later.date + ', after today; move or delete it before archiving');
        }
      }
      if (archived === false) changes.archivedOn = null;
      if (changes.archivedOn || valuation !== 'balance') releaseDefaultAccount(state, id);
      return applyPatch(account, changes);
    });
  },

  async setSyncedAccountArchivedOn(id, day) {
    const archivedOn = day === null ? null : requireDayKey(day, 'day');
    return updateState((state) => {
      const account = requireById(state.accounts, id, 'account');
      requireSynced(account, 'its archive day is set');
      if (archivedOn !== null) {
        const later = [...state.trades.filter((row) => row.accountId === id), ...state.transactions.filter((row) => touchesAccount(row, id))]
          .map((row) => row.date)
          .filter((date) => date > archivedOn)
          .sort()[0];
        if (later !== undefined) throw new Error(account.name + ' has a movement on ' + later + ', after ' + archivedOn + '; it cannot be archived before it');
      }
      if (archivedOn !== null) releaseDefaultAccount(state, id);
      return applyPatch(account, { archivedOn });
    });
  },

  async deleteAccount(id) {
    await updateState((state) => {
      const account = requireById(state.accounts, id, 'account');
      // The next sync would create it again (ADR 0031); archiving stays.
      if (isSyncedAccount(account)) {
        throw new Error(account.name + ' is synced from ' + account.origin?.source + ': the next sync would create it again; archive it instead');
      }
      // A transaction is money that moved, and the original is never lost
      // (rule 7): its account stays, archived, rather than leaving it
      // pointing at nothing.
      if (state.transactions.some((row) => touchesAccount(row, id))) {
        throw new Error('this account has transactions; archive it instead');
      }
      const removed = new Set([
        id,
        ...[...state.observations, ...state.trades, ...state.prices].filter((row) => row.accountId === id).map((row) => row.id),
      ]);
      state.accounts = state.accounts.filter((row) => row.id !== id);
      releaseDefaultAccount(state, id);
      state.observations = state.observations.filter((row) => !removed.has(row.id));
      state.trades = state.trades.filter((row) => !removed.has(row.id));
      state.prices = state.prices.filter((row) => !removed.has(row.id));
      state.links = state.links.filter((link) => !removed.has(link.from) && !removed.has(link.to));
      return undefined;
    });
  },

  async getObservations(options) {
    const state = await readState();
    return state.observations.filter((observation) => {
      if (options?.accountId !== undefined && observation.accountId !== options.accountId) {
        return false;
      }
      if (options?.from !== undefined && observation.date < options.from) return false;
      if (options?.to !== undefined && observation.date > options.to) return false;
      return true;
    });
  },

  async recordObservation(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const accountId = requireRefOfType(draft.accountId, 'accountId', ['account']);
    const kind = requireOneOf(draft.kind, 'kind', OBSERVATION_KINDS, 'balance');
    const amount = requireMinorUnits(draft.amount, 'amount');
    const date = requireDayKey(draft.date, 'date');
    const currency = requireCurrency(draft.currency);

    return updateState((state) => {
      const account = requireById(state.accounts, accountId, 'account');
      requireNotSynced(account, 'type a balance');
      requireValuation(account, 'balance');
      requireSignForAccount(account, amount);
      /** @type {import('../../domain/types.js').FinanceObservation} */
      const observation = {
        ...envelope('observation', draft.source ?? 'user'),
        accountId,
        kind: /** @type {any} */ (kind),
        amount,
        currency,
        date,
        observedAt: typeof draft.observedAt === 'string' ? draft.observedAt : now(),
        origin: requireOrigin(draft.origin),
      };
      state.observations.push(observation);
      return observation;
    });
  },

  async upsertSyncedBalance(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const accountId = requireRefOfType(draft.accountId, 'accountId', ['account']);
    const amount = requireMinorUnits(draft.amount, 'amount');
    const date = requireDayKey(draft.date, 'date');
    const currency = requireCurrency(draft.currency);

    return updateState((state) => {
      const account = requireById(state.accounts, accountId, 'account');
      requireValuation(account, 'balance');
      requireSynced(account, 'its balances are typed');
      requireSignForAccount(account, amount);
      const existing = state.observations.find((row) => row.accountId === accountId && row.kind === 'balance' && row.date === date);
      if (existing !== undefined) return applyPatch(existing, { amount, observedAt: now() });
      /** @type {import('../../domain/types.js').FinanceObservation} */
      const observation = {
        ...envelope('observation', draft.source ?? 'integration'),
        accountId,
        kind: 'balance',
        amount,
        currency,
        date,
        observedAt: now(),
        origin: null,
      };
      state.observations.push(observation);
      return observation;
    });
  },

  async updateObservation(id, patch) {
    const validated = validatePatch(/** @type {Record<string, unknown>} */ (patch), OBSERVATION_PATCH_FIELDS);
    return updateState((state) => {
      const observation = requireById(state.observations, id, 'observation');
      requireNotSynced(requireById(state.accounts, observation.accountId, 'account'), 'correct a balance');
      if (typeof validated.amount === 'number') {
        requireSignForAccount(requireById(state.accounts, observation.accountId, 'account'), validated.amount);
      }
      return applyPatch(observation, validated);
    });
  },

  async deleteObservation(id) {
    await updateState((state) => {
      const index = state.observations.findIndex((observation) => observation.id === id);
      if (index === -1) throw new Error('no observation with id ' + id);
      const owner = state.accounts.find((account) => account.id === state.observations[index].accountId);
      if (owner !== undefined) requireNotSynced(owner, 'delete a balance');
      state.observations.splice(index, 1);
      state.links = state.links.filter((link) => link.from !== id && link.to !== id);
      return undefined;
    });
  },

  async getTrades(options) {
    const state = await readState();
    return state.trades.filter((trade) => options?.accountId === undefined || trade.accountId === options.accountId);
  },

  async createTrade(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const accountId = requireRefOfType(draft.accountId, 'accountId', ['account']);
    const date = requireDayKey(draft.date, 'date');
    const direction = requireOneOf(draft.direction, 'direction', TRADE_DIRECTIONS);
    const units = requireUnits(draft.units);
    const price = requireNonNegativeMinorUnits(draft.price, 'price');
    const fee = requireNonNegativeMinorUnits(draft.fee ?? 0, 'fee');
    const currency = requireCurrency(draft.currency);

    return updateState((state) => {
      const account = requireById(state.accounts, accountId, 'account');
      requireValuation(account, 'units');
      requireNotSynced(account, 'type a trade');
      /** @type {import('../../domain/types.js').Trade} */
      const trade = {
        ...envelope('trade', draft.source ?? 'user'),
        accountId,
        date,
        direction: /** @type {any} */ (direction),
        units,
        price,
        fee,
        currency,
        origin: null,
      };
      requireUnitsNeverNegative([...state.trades.filter((row) => row.accountId === accountId), trade]);
      state.trades.push(trade);
      return trade;
    });
  },

  async updateTrade(id, patch) {
    const validated = validatePatch(/** @type {Record<string, unknown>} */ (patch), TRADE_PATCH_FIELDS);
    return updateState((state) => {
      const trade = requireById(state.trades, id, 'trade');
      requireNotSynced(requireById(state.accounts, trade.accountId, 'account'), 'correct a trade');
      // Checked as the holding's trades would stand after the change: a
      // smaller or later buy can strand a sell that depended on it.
      requireUnitsNeverNegative(
        state.trades.filter((row) => row.accountId === trade.accountId).map((row) => (row.id === id ? { ...row, ...validated } : row))
      );
      return applyPatch(trade, validated);
    });
  },

  async deleteTrade(id) {
    await updateState((state) => {
      const trade = requireById(state.trades, id, 'trade');
      requireNotSynced(requireById(state.accounts, trade.accountId, 'account'), 'delete a trade');
      requireUnitsNeverNegative(state.trades.filter((row) => row.accountId === trade.accountId && row.id !== id));
      state.trades = state.trades.filter((row) => row.id !== id);
      state.links = state.links.filter((link) => link.from !== id && link.to !== id);
      return undefined;
    });
  },

  async upsertTradeByOrigin(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const origin = requireOrigin(draft.origin);
    if (origin === null) throw new Error('upsertTradeByOrigin needs an origin with source and externalId');
    const source = requireText(origin.source, 'origin.source');
    const externalId = requireText(origin.externalId, 'origin.externalId');
    const accountId = requireRefOfType(draft.accountId, 'accountId', ['account']);
    const date = requireDayKey(draft.date, 'date');
    const direction = requireOneOf(draft.direction, 'direction', TRADE_DIRECTIONS);
    const units = requireUnits(draft.units);
    const price = requireNonNegativeMinorUnits(draft.price, 'price');
    const fee = requireNonNegativeMinorUnits(draft.fee ?? 0, 'fee');
    const currency = requireCurrency(draft.currency);
    const stamped = { source, externalId, syncedAt: now(), sourceUpdatedAt: null };

    return updateState((state) => {
      const account = requireById(state.accounts, accountId, 'account');
      requireValuation(account, 'units');
      requireSynced(account, 'its trades are typed');
      const existing = state.trades.find(
        (row) => row.origin !== null && row.origin.source === source && row.origin.externalId === externalId
      );
      // The source owns every field, the holding included.
      /** @type {import('../../domain/types.js').Trade} */
      const next =
        existing === undefined
          ? { ...envelope('trade', draft.source ?? 'integration'), accountId, date, direction: /** @type {any} */ (direction), units, price, fee, currency, origin: stamped }
          : { ...existing, accountId, date, direction: /** @type {any} */ (direction), units, price, fee, currency, origin: stamped };
      // Judged as each holding the write touches would stand after it.
      requireUnitsNeverNegative([...state.trades.filter((row) => row.accountId === accountId && row.id !== next.id), next]);
      if (existing !== undefined && existing.accountId !== accountId) {
        requireUnitsNeverNegative(state.trades.filter((row) => row.accountId === existing.accountId && row.id !== next.id));
      }
      if (existing === undefined) {
        state.trades.push(next);
        return next;
      }
      return applyPatch(existing, { accountId, date, direction, units, price, fee, currency, origin: stamped });
    });
  },

  async replaceSyncedTrades(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const source = requireOneOf(draft.source, 'source', ORIGIN_SOURCE_VALUES);
    const accountId = requireRefOfType(draft.accountId, 'accountId', ['account']);
    if (!Array.isArray(draft.trades)) throw new Error('trades must be a list');
    const seen = new Set();
    const wanted = draft.trades.map((entry) => {
      const row = /** @type {Record<string, unknown>} */ (entry);
      const externalId = requireText(row.externalId, 'externalId');
      if (seen.has(externalId)) throw new Error('trade ' + externalId + ' is listed twice');
      seen.add(externalId);
      return {
        externalId,
        date: requireDayKey(row.date, 'date'),
        direction: /** @type {any} */ (requireOneOf(row.direction, 'direction', TRADE_DIRECTIONS)),
        units: requireUnits(row.units),
        price: requireNonNegativeMinorUnits(row.price, 'price'),
        fee: requireNonNegativeMinorUnits(row.fee ?? 0, 'fee'),
        currency: requireCurrency(row.currency),
      };
    });

    return updateState((state) => {
      const account = requireById(state.accounts, accountId, 'account');
      requireValuation(account, 'units');
      requireSynced(account, 'its trades are typed');
      const owned = (/** @type {import('../../domain/types.js').Trade} */ row) =>
        row.accountId === accountId && row.origin !== null && row.origin.source === source;
      const existing = new Map(state.trades.filter(owned).map((row) => [/** @type {any} */ (row.origin).externalId, row]));
      const stamped = (/** @type {string} */ externalId) => ({ source, externalId, syncedAt: now(), sourceUpdatedAt: null });
      const counts = { created: 0, updated: 0, removed: 0, unchanged: 0 };
      /** @type {import('../../domain/types.js').Trade[]} */
      const next = [];
      /** @type {import('../../domain/types.js').Trade[]} */
      const fresh = [];
      /** @type {Array<[import('../../domain/types.js').Trade, Record<string, unknown>]>} */
      const patches = [];
      for (const want of wanted) {
        const { externalId, ...fields } = want;
        const old = existing.get(externalId);
        if (old === undefined) {
          counts.created += 1;
          const created = { ...envelope('trade', 'integration'), accountId, ...fields, origin: stamped(externalId) };
          next.push(created);
          fresh.push(created);
        } else if (Object.entries(fields).every(([key, value]) => /** @type {any} */ (old)[key] === value)) {
          counts.unchanged += 1;
          next.push(old);
        } else {
          counts.updated += 1;
          patches.push([old, { ...fields, origin: stamped(externalId) }]);
          next.push({ ...old, ...fields });
        }
      }
      counts.removed = [...existing.keys()].filter((id) => !seen.has(id)).length;
      // Judged once, on the holding as the whole set leaves it.
      requireUnitsNeverNegative([...state.trades.filter((row) => row.accountId === accountId && !owned(row)), ...next]);
      for (const [old, patch] of patches) applyPatch(old, patch);
      const removedIds = new Set([...existing.values()].filter((row) => !seen.has(/** @type {any} */ (row.origin).externalId)).map((row) => row.id));
      state.trades.push(...fresh);
      if (removedIds.size > 0) {
        state.trades = state.trades.filter((row) => !removedIds.has(row.id));
        state.links = state.links.filter((link) => !removedIds.has(link.from) && !removedIds.has(link.to));
      }
      return counts;
    });
  },

  async getPrices(options) {
    const state = await readState();
    return state.prices.filter((price) => options?.accountId === undefined || price.accountId === options.accountId);
  },

  async recordPrice(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const accountId = requireRefOfType(draft.accountId, 'accountId', ['account']);
    const date = requireDayKey(draft.date, 'date');
    const amount = requireNonNegativeMinorUnits(draft.price, 'price');
    const currency = requireCurrency(draft.currency);

    return updateState((state) => {
      const account = requireById(state.accounts, accountId, 'account');
      requireValuation(account, 'units');
      requireNotSynced(account, 'type a price');
      // One price per holding per day: a second one for the same day
      // corrects it, rather than leaving two answers for one date.
      const existing = state.prices.find((row) => row.accountId === accountId && row.date === date);
      if (existing !== undefined) return applyPatch(existing, { price: amount });
      /** @type {import('../../domain/types.js').Price} */
      const price = {
        ...envelope('price', draft.source ?? 'user'),
        accountId,
        date,
        price: amount,
        currency,
      };
      state.prices.push(price);
      return price;
    });
  },

  async updatePrice(id, patch) {
    const validated = validatePatch(/** @type {Record<string, unknown>} */ (patch), PRICE_PATCH_FIELDS);
    return updateState((state) => {
      const price = requireById(state.prices, id, 'price');
      requireNotSynced(requireById(state.accounts, price.accountId, 'account'), 'correct a price');
      const date = validated.date ?? price.date;
      if (state.prices.some((row) => row.id !== id && row.accountId === price.accountId && row.date === date)) {
        throw new Error('this holding already has a price on ' + date + '; correct that one instead');
      }
      return applyPatch(price, validated);
    });
  },

  async deletePrice(id) {
    await updateState((state) => {
      const price = requireById(state.prices, id, 'price');
      requireNotSynced(requireById(state.accounts, price.accountId, 'account'), 'delete a price');
      state.prices = state.prices.filter((row) => row.id !== id);
      state.links = state.links.filter((link) => link.from !== id && link.to !== id);
      return undefined;
    });
  },

  async upsertSyncedPrice(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const accountId = requireRefOfType(draft.accountId, 'accountId', ['account']);
    const date = requireDayKey(draft.date, 'date');
    const amount = requireNonNegativeMinorUnits(draft.price, 'price');
    const currency = requireCurrency(draft.currency);

    return updateState((state) => {
      const account = requireById(state.accounts, accountId, 'account');
      requireValuation(account, 'units');
      requireSynced(account, 'its prices are typed');
      const existing = state.prices.find((row) => row.accountId === accountId && row.date === date);
      if (existing !== undefined) return applyPatch(existing, { price: amount });
      /** @type {import('../../domain/types.js').Price} */
      const price = { ...envelope('price', draft.source ?? 'integration'), accountId, date, price: amount, currency };
      state.prices.push(price);
      return price;
    });
  },

  async getTransactions(options) {
    const state = await readState();
    const filtered = state.transactions.filter((transaction) => {
      if (options?.from !== undefined && transaction.date < options.from) return false;
      if (options?.to !== undefined && transaction.date > options.to) return false;
      return true;
    });
    // Newest by date, a movement backdated today among the days it belongs
    // to; on one day, the one recorded last first.
    return mostRecent(filtered.sort((a, b) => a.date.localeCompare(b.date)), options);
  },

  async getTransaction(id) {
    return (await readState()).transactions.find((transaction) => transaction.id === id) ?? null;
  },

  async createTransaction(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const date = requireDayKey(draft.date, 'date');
    const amount = requireSignedAmount(draft.amount);
    const currency = requireCurrency(draft.currency);
    const accountId = requireRefOfType(draft.accountId, 'accountId', ['account']);
    const counterAccountId = TRANSACTION_PATCH_FIELDS.counterAccountId(draft.counterAccountId ?? null);
    const categoryId = TRANSACTION_PATCH_FIELDS.categoryId(draft.categoryId ?? null);
    const notCounted = requireBoolean(draft.notCounted ?? false, 'notCounted');
    const countedOver = requireCountedOver(draft.countedOver ?? null);
    const tags = requireTags(draft.tags ?? []);
    const description = requireString(draft.description ?? '', 'description');
    const note = requireString(draft.note ?? '', 'note');
    const origin = requireOrigin(draft.origin);

    return updateState((state) => {
      /** @type {import('../../domain/types.js').Transaction} */
      const transaction = {
        ...envelope('transaction', draft.source ?? 'user'),
        date,
        amount,
        currency,
        description,
        accountId,
        counterAccountId,
        categoryId,
        notCounted,
        countedOver,
        tags,
        note,
        origin: /** @type {any} */ (origin),
      };
      requireValidTransaction(state, transaction);
      state.transactions.push(transaction);
      return transaction;
    });
  },

  async updateTransaction(id, patch) {
    const validated = validatePatch(
      /** @type {Record<string, unknown>} */ (patch),
      TRANSACTION_PATCH_FIELDS
    );
    return updateState((state) => {
      const target = requireById(state.transactions, id, 'transaction');
      /** @type {Record<string, unknown>} */
      const changes = { ...validated };
      // Choosing a counter account makes a movement a transfer, and a
      // transfer has no category: it is cleared rather than refused, so
      // "this was a transfer" is one correction. A category sent with it is
      // a contradiction, and requireValidTransaction refuses it.
      if (typeof changes.counterAccountId === 'string' && !('categoryId' in changes)) changes.categoryId = null;
      const next = /** @type {import('../../domain/types.js').Transaction} */ ({ ...target, ...changes });
      requireValidTransaction(state, next);
      requirePairsHold(state, next);
      return applyPatch(target, changes);
    });
  },

  async deleteTransaction(id) {
    await updateState((state) => {
      const index = state.transactions.findIndex((transaction) => transaction.id === id);
      if (index === -1) throw new Error('no transaction with id ' + id);
      state.transactions.splice(index, 1);
      state.links = state.links.filter((link) => link.from !== id && link.to !== id);
      return undefined;
    });
  },

  async upsertTransactionByOrigin(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const origin = requireOrigin(draft.origin);
    if (origin === null) {
      throw new Error('upsertTransactionByOrigin needs an origin with source and externalId');
    }
    const source = requireText(origin.source, 'origin.source');
    const externalId = requireText(origin.externalId, 'origin.externalId');

    // Found or made in one turn: the same movement imported twice at once is one transaction.
    return inTurn('transaction:' + source + ':' + externalId, async () => {
      const state = await readState();
      const existing = state.transactions.find(
        (transaction) =>
          transaction.origin !== null &&
          transaction.origin.source === source &&
          transaction.origin.externalId === externalId
      );

      // A line seen for the first time is created whole: what it carries for
      // your zone -- a transfer's counter account, a category -- is where it
      // starts, the way a one-off import files it. From then on it is yours.
      if (existing === undefined) return jsonAdapter.createTransaction(input);

      // THE IMPORTER OWNS THE LEFT COLUMN, YOU OWN THE RIGHT ONE (ADR 0023).
      //
      //   source-owned   date amount currency description accountId origin
      //   yours          categoryId counterAccountId notCounted countedOver tags note links
      //
      // Re-running an import must never wipe a category you set by hand, or
      // undo a transfer you recognised. That is the whole reason this method
      // exists instead of a plain overwrite: only the left column is read
      // from the input, whatever else it carries.
      const sourceZone = pickSourceZone(draft);
      return updateState((inner) => {
        const target = requireById(inner.transactions, existing.id, 'transaction');
        const next = /** @type {import('../../domain/types.js').Transaction} */ ({ ...target, ...sourceZone });
        requireValidTransaction(inner, next);
        // The pair is yours and stays through a re-import (ADR 0055); a source
        // that rewrites an end so that the pair breaks is refused, as any
        // re-import that breaks a rule is.
        requirePairsHold(inner, next);
        return applyPatch(target, { ...sourceZone, origin: { ...origin, syncedAt: now() } });
      });
    });
  },

  async getSnapshots(options) {
    return mostRecent((await readState()).snapshots, options);
  },

  async recordSnapshot(input) {
    const draft = /** @type {Record<string, unknown>} */ (input);
    const date = requireDayKey(draft.date, 'date');

    return updateState((state) => {
      /** @type {import('../../domain/types.js').NetWorthSnapshot} */
      const snapshot = {
        id: createId('snapshot'),
        date,
        netWorth: requireMinorUnits(draft.netWorth, 'netWorth'),
        cash: requireMinorUnits(draft.cash ?? 0, 'cash'),
        invested: requireMinorUnits(draft.invested ?? 0, 'invested'),
        otherAssets: requireMinorUnits(draft.otherAssets ?? 0, 'otherAssets'),
        liabilities: requireMinorUnits(draft.liabilities ?? 0, 'liabilities'),
        currency: typeof draft.currency === 'string' ? draft.currency : state.profile.baseCurrency,
        // The rates are stored with the snapshot so the past stays fixed.
        // Converting historic figures at today's rate rewrites your history
        // every time you look at it.
        rates: typeof draft.rates === 'object' && draft.rates !== null
          ? /** @type {Record<string, number>} */ (draft.rates)
          : {},
        notes: typeof draft.notes === 'string' ? draft.notes : '',
        createdAt: now(),
        source: /** @type {any} */ (requireOneOf(draft.source, 'source', SOURCE_KINDS, 'derived')),
      };
      // One snapshot per day: a second run the same day corrects it rather
      // than adding a duplicate point to the series.
      const index = state.snapshots.findIndex((entry) => entry.date === date);
      if (index === -1) state.snapshots.push(snapshot);
      else state.snapshots[index] = { ...snapshot, id: state.snapshots[index].id };
      return snapshot;
    });
  },

  async getSyncStates() {
    return (await readState()).syncStates;
  },

  async updateSyncState(integration, patch) {
    const name = requireText(integration, 'integration');
    const validated = validatePatch(
      /** @type {Record<string, unknown>} */ (patch),
      SYNC_STATE_PATCH_FIELDS
    );
    return updateState((state) => {
      const existing = state.syncStates.find((entry) => entry.integration === name);
      if (existing !== undefined) {
        Object.assign(existing, validated, { integration: name });
        return existing;
      }
      /** @type {import('../../domain/types.js').SyncState} */
      const created = {
        integration: name,
        lastRunAt: null,
        status: 'never',
        error: '',
        itemCount: 0,
        ...validated,
      };
      state.syncStates.push(created);
      return created;
    });
  },

  async getRuns(options = {}) {
    const { schedule, limit } = options;
    const runs = (await readState()).runs
      .filter((run) => schedule === undefined || run.schedule === schedule)
      .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
    return limit === undefined ? runs : runs.slice(0, limit);
  },

  async recordRun(input) {
    const run = validateRun(/** @type {Record<string, unknown>} */ (input));
    return updateState((state) => {
      state.runs.push(run);
      return run;
    });
  },

  async removeRunsBefore(before) {
    const cutoff = Date.parse(/** @type {string} */ (requireNullableInstant(before, 'before')));
    return updateState((state) => {
      const kept = state.runs.filter((run) => Date.parse(run.startedAt) >= cutoff);
      const removed = state.runs.length - kept.length;
      state.runs = kept;
      return removed;
    });
  },

  async hasDemoFinance() {
    const selection = selectDemoFinance(await readState(), await readSeed());
    return Object.values(selection).some((rows) => rows.length > 0);
  },

  async removeDemoFinance() {
    const seed = await readSeed();
    const { backupPath, result } = await updateStateWithBackup('demo-finance', (state) => {
      const { accounts, observations, trades, prices, transactions, snapshots } = selectDemoFinance(state, seed);
      const removedIds = new Set([...accounts, ...observations, ...trades, ...prices, ...transactions, ...snapshots].map((row) => row.id));
      const links = state.links.filter((link) => removedIds.has(link.from) || removedIds.has(link.to));

      state.accounts = state.accounts.filter((row) => !removedIds.has(row.id));
      for (const account of accounts) releaseDefaultAccount(state, account.id);
      state.observations = state.observations.filter((row) => !removedIds.has(row.id));
      state.trades = state.trades.filter((row) => !removedIds.has(row.id));
      state.prices = state.prices.filter((row) => !removedIds.has(row.id));
      state.transactions = state.transactions.filter((row) => !removedIds.has(row.id));
      state.snapshots = state.snapshots.filter((row) => !removedIds.has(row.id));
      state.links = state.links.filter((link) => !removedIds.has(link.from) && !removedIds.has(link.to));

      return {
        accounts: accounts.length,
        observations: observations.length,
        trades: trades.length,
        prices: prices.length,
        transactions: transactions.length,
        snapshots: snapshots.length,
        links: links.length,
      };
    });
    return { backupPath, removed: result };
  },

  async backupTo(destination, folderName, options = {}) {
    const key = options.key ?? null;
    if (key !== null && typeof key !== 'string') throw new Error('the backup key must be a string');
    await backupTo(requireAbsolutePath(destination), requireText(folderName, 'folderName'), { key });
  },

  async listBackups(destination) {
    return listBackupFolders(requireAbsolutePath(destination));
  },

  async removeBackups(destination, folderNames) {
    return removeBackupFolders(requireAbsolutePath(destination), folderNames);
  },

  async backupData(label) {
    return { backupPath: await backupState(requireText(label, 'label')) };
  },

  async reset() {
    return resetState();
  },

  async convertStorage(to, options) {
    if (to !== 'json' && to !== 'sqlite') throw new Error('convert to "json" or "sqlite", received ' + JSON.stringify(to));
    return convertStorage(to, { write: options?.write === true });
  },

  async moveData(destination, options) {
    return moveDataTo(requireAbsolutePath(destination), { write: options?.write === true });
  },

  describeStorage() {
    return workingPath();
  },
};
