/**
 * When an if-then commitment comes back (ADR 0090): when the goal it
 * protects slips -- past the period its horizon set, or past its target date
 * -- because a plan never shown again does nothing. Derived on the way to the
 * screen, never stored.
 *
 * Pure, plain Node: relative imports only.
 */

import { slippedPeriod } from './goals.js';

/** @typedef {import('../types.js').Commitment} Commitment */
/** @typedef {import('../types.js').Goal} Goal */

/**
 * @typedef {object} DueCommitment
 * @property {Commitment} commitment
 * @property {Goal} goal the open goal it protects
 * @property {number | null} slipped the period the goal is in once past its first, as `slippedPeriod`
 * @property {boolean} targetPassed the goal's target date is before today
 */

/**
 * Whether the goal a commitment protects has slipped today.
 *
 * @param {Goal} goal
 * @param {string} todayKey
 * @returns {{ slipped: number | null, targetPassed: boolean }}
 */
export function goalSlip(goal, todayKey) {
  return {
    slipped: slippedPeriod(goal, todayKey),
    targetPassed: goal.targetDate !== null && goal.targetDate < todayKey,
  };
}

/**
 * The commitments to show again today: each one not dropped whose goal is
 * open and has slipped, the goal that slipped longest first, then the oldest
 * commitment.
 *
 * @param {{ commitment: Commitment, goalId: string }[]} pairs from `getCommitmentsWithGoals`
 * @param {readonly Goal[]} goals
 * @param {string} todayKey
 * @returns {DueCommitment[]}
 */
export function commitmentsDue(pairs, goals, todayKey) {
  const byId = new Map(goals.map((goal) => [goal.id, goal]));
  /** @type {DueCommitment[]} */
  const due = [];
  for (const { commitment, goalId } of pairs) {
    const goal = byId.get(goalId);
    if (commitment.droppedOn !== null || goal === undefined || goal.done) continue;
    const slip = goalSlip(goal, todayKey);
    if (slip.slipped === null && !slip.targetPassed) continue;
    due.push({ commitment, goal, ...slip });
  }
  return due.sort(
    (a, b) =>
      (b.slipped ?? 1) - (a.slipped ?? 1) ||
      (a.commitment.createdAt < b.commitment.createdAt ? -1 : a.commitment.createdAt > b.commitment.createdAt ? 1 : 0)
  );
}
