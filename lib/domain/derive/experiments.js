/**
 * Where an experiment stands, derived from its days and today (ADR 0089).
 * Nothing here is stored: an experiment keeps its first and last day and the
 * day a review closed it, and everything else follows from the calendar.
 *
 * Pure, plain Node: relative imports only.
 */

import { daysBetween, shiftDayKey } from '../dates.js';

/** @typedef {import('../types.js').Experiment} Experiment */

/**
 * - `planned`: declared, not started yet
 * - `running`: today is one of its days
 * - `due`: its days are over and no review has closed it yet
 * - `closed`: a review closed it
 *
 * @typedef {'planned' | 'running' | 'due' | 'closed'} ExperimentStatus
 */

/**
 * @param {Experiment} experiment
 * @param {string} todayKey
 * @returns {ExperimentStatus}
 */
export function experimentStatus(experiment, todayKey) {
  if (experiment.closedOn !== null) return 'closed';
  if (todayKey < experiment.from) return 'planned';
  if (todayKey <= experiment.to) return 'running';
  return 'due';
}

/**
 * The last day the experiment ran: its planned last day, or the day it was
 * closed when a review ended it early.
 *
 * @param {Experiment} experiment
 * @returns {string}
 */
export function lastDayOf(experiment) {
  return experiment.closedOn !== null && experiment.closedOn < experiment.to ? experiment.closedOn : experiment.to;
}

/**
 * The days an experiment covers, both ends counted: as planned while it is
 * open, as it ran once closed.
 *
 * @param {Experiment} experiment
 * @returns {number}
 */
export function experimentLength(experiment) {
  return daysBetween(experiment.from, lastDayOf(experiment)) + 1;
}

/**
 * Which of its days today is, counting the first as 1; null when today is not
 * one of them.
 *
 * @param {Experiment} experiment
 * @param {string} todayKey
 * @returns {number | null}
 */
export function experimentDay(experiment, todayKey) {
  if (todayKey < experiment.from || todayKey > lastDayOf(experiment)) return null;
  return daysBetween(experiment.from, todayKey) + 1;
}

/**
 * Do two stretches of days share one? Both ends counted.
 *
 * @param {{ from: string, to: string }} a
 * @param {{ from: string, to: string }} b
 * @returns {boolean}
 */
export function spansOverlap(a, b) {
  return a.from <= b.to && b.from <= a.to;
}

/**
 * The experiments the Review screen shows for a week: every one still open
 * -- planned, running or waiting for a review, whatever week is read -- and
 * each closed one whose days touch the week, or that was closed in it or in
 * the week after, when a week is usually reviewed. Oldest first.
 *
 * @param {readonly Experiment[]} experiments
 * @param {{ from: string, to: string }} week
 * @returns {Experiment[]}
 */
export function experimentsForWeek(experiments, week) {
  return experiments
    .filter((experiment) =>
      experiment.closedOn === null ||
      spansOverlap({ from: experiment.from, to: lastDayOf(experiment) }, week) ||
      (experiment.closedOn >= week.from && experiment.closedOn <= shiftDayKey(week.to, 7)))
    .sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
}
