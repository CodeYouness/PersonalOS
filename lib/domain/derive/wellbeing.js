/**
 * The monthly wellbeing scale's numbers (ADR 0092), derived from the five
 * stored answers, never stored: the WHO-5 raw score, 0 to 25, times 4 -- the
 * 0 to 100 the WHO scores it on.
 *
 * Pure, plain Node: relative imports only.
 */

import { monthOf } from '../dates.js';

/** @typedef {import('../types.js').WellbeingCheck} WellbeingCheck */

/**
 * @param {WellbeingCheck} check
 * @returns {number} 0 to 100
 */
export function wellbeingScore(check) {
  return check.answers.reduce((sum, answer) => sum + answer, 0) * 4;
}

/**
 * This month's check, the one before it that was answered, and whether this
 * month is still to answer.
 *
 * @param {readonly WellbeingCheck[]} checks
 * @param {string} todayKey
 * @returns {{ month: string, current: WellbeingCheck | null, previous: WellbeingCheck | null }}
 */
export function wellbeingNow(checks, todayKey) {
  const month = monthOf(todayKey);
  const current = checks.find((check) => check.month === month) ?? null;
  const earlier = checks.filter((check) => check.month < month).sort((a, b) => (a.month < b.month ? 1 : -1));
  return { month, current, previous: earlier[0] ?? null };
}

