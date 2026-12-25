/**
 * Where an experiment stands, derived from its days and today (ADR 0089).
 * Nothing here is stored: an experiment keeps its first and last day and the
 * day a review closed it, and everything else follows from the calendar.
 *
 * Pure, plain Node: relative imports only.
 */

import { dayKeyRange, daysBetween, shiftDayKey } from '../dates.js';
import { PAUSED } from '../habit-skip.js';
import { habitRate, habitValueOn, isComplete, isScheduledOn, skipOn } from './habits.js';
import { readingSummary } from './week.js';

/** @typedef {import('../types.js').Experiment} Experiment */
/** @typedef {import('../types.js').Habit} Habit */
/** @typedef {import('../types.js').DailyLog} DailyLog */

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

/**
 * One day of a challenge, as its strip shows it:
 * - `future`: not reached yet
 * - `off`: none of its habits was scheduled, or every one was paused
 * - `unrecorded`: a day gone, or today, with nothing said for any of them
 * - `full`: every habit scheduled that day kept
 * - `high` / `mid` / `low` / `zero`: some kept, by the share kept
 *
 * @typedef {'future' | 'off' | 'unrecorded' | 'full' | 'high' | 'mid' | 'low' | 'zero'} ChallengeDayState
 */

/**
 * @typedef {object} ChallengeReading
 * @property {number} day which of its days today is, the last once they are over
 * @property {number} length its days, both ends counted
 * @property {number} fullDays the days so far on which every habit was kept
 * @property {number} run full days in a row up to today -- today counted
 *   once it is full, never held against while it is still going
 * @property {{ date: string, state: ChallengeDayState }[]} days one per day, first to last
 * @property {{ habit: Habit, kept: number, scheduled: number, today: boolean | null }[]} habits
 *   each habit's days kept of its days scheduled so far (`habitRate`), and
 *   whether it is kept today -- null when it is not scheduled today
 */

/**
 * A challenge read (ADR 0098): an experiment measured by habits, day by day.
 * A day is full when every habit of the challenge scheduled that day was
 * kept against that day's target; a paused habit leaves the day, as it
 * leaves a habit's rate (ADR 0037). Nothing here is stored: the days come
 * from the experiment, the values from the daily logs (rule 6).
 *
 * @param {Experiment} experiment
 * @param {readonly Habit[]} habits the habits it is measured by
 * @param {readonly DailyLog[]} logs any days; the experiment's are picked out
 * @param {string} todayKey
 * @returns {ChallengeReading}
 */
export function challengeReading(experiment, habits, logs, todayKey) {
  const last = lastDayOf(experiment);
  const byDate = new Map(logs.map((log) => [log.date, log]));
  const reached = todayKey < last ? todayKey : last;

  /** @type {{ date: string, state: ChallengeDayState }[]} */
  const days = dayKeyRange(experiment.from, last).map((date) => ({
    date,
    state: date > todayKey ? 'future' : dayState(habits, byDate.get(date), date),
  }));

  let run = 0;
  for (let index = days.length - 1; index >= 0; index -= 1) {
    const { date, state } = days[index];
    if (state === 'future' || state === 'off') continue;
    if (state === 'full') run += 1;
    else if (date !== todayKey) break;
  }

  const todayLog = byDate.get(todayKey);
  return {
    day: todayKey < experiment.from ? 0 : daysBetween(experiment.from, reached) + 1,
    length: experimentLength(experiment),
    fullDays: days.filter((d) => d.state === 'full').length,
    run,
    days,
    habits: habits.map((habit) => {
      const { kept, scheduled } =
        todayKey < experiment.from ? { kept: 0, scheduled: 0 } : habitRate(habit, [...byDate.values()], { from: experiment.from, to: reached });
      const inside = todayKey >= experiment.from && todayKey <= last;
      return {
        habit,
        kept,
        scheduled,
        today: inside && isScheduledOn(habit, todayKey)
          ? isComplete(habit, todayKey, todayLog === undefined ? undefined : habitValueOn(habit, todayLog))
          : null,
      };
    }),
  };
}

/** How many days before a challenge its mood and energy are read against. */
export const CHALLENGE_BEFORE_DAYS = 30;

/** @typedef {{ days: number | null, mean: number | null }} Reading a mean and the days it rests on */

/**
 * @typedef {object} ChallengeSummary
 * @property {{ id: string, label: string, kept: number, scheduled: number, paused: number, missed: import('./habits.js').HabitRate['missed'] }[]} habits
 *   each habit over the challenge's days so far, as `habitRate` reads it
 * @property {{ during: Reading, before: Reading }} mood
 * @property {{ during: Reading, before: Reading }} energy
 */

/**
 * What a challenge's days say, for the review that closes it: each habit's
 * days kept, its missed days by reason, and mood and energy over its days
 * beside the CHALLENGE_BEFORE_DAYS days before it. Null before its first day.
 *
 * It sets two stretches side by side and says nothing about why they differ:
 * the verdict is the review's (ADR 0089).
 *
 * @param {Experiment} experiment
 * @param {readonly Habit[]} habits the habits it is measured by
 * @param {readonly DailyLog[]} logs any days; both stretches are picked out
 * @param {string} todayKey
 * @returns {ChallengeSummary | null}
 */
export function challengeSummary(experiment, habits, logs, todayKey) {
  if (todayKey < experiment.from) return null;
  const last = lastDayOf(experiment);
  const span = { from: experiment.from, to: todayKey < last ? todayKey : last };
  const during = logs.filter((log) => log.date >= span.from && log.date <= span.to);
  const beforeFrom = shiftDayKey(experiment.from, -CHALLENGE_BEFORE_DAYS);
  const before = logs.filter((log) => log.date >= beforeFrom && log.date < experiment.from);
  return {
    habits: habits.map((habit) => {
      const { kept, scheduled, paused, missed } = habitRate(habit, during, span);
      return { id: habit.id, label: habit.label, kept, scheduled, paused, missed };
    }),
    mood: { during: readingSummary(during, 'mood'), before: readingSummary(before, 'mood') },
    energy: { during: readingSummary(during, 'energy'), before: readingSummary(before, 'energy') },
  };
}

/**
 * @param {readonly Habit[]} habits
 * @param {DailyLog | undefined} log
 * @param {string} date
 * @returns {ChallengeDayState}
 */
function dayState(habits, log, date) {
  let counted = 0;
  let kept = 0;
  let said = false;
  for (const habit of habits) {
    if (!isScheduledOn(habit, date)) continue;
    const value = log === undefined ? undefined : habitValueOn(habit, log);
    const skip = log === undefined ? null : skipOn(log, habit.id);
    const complete = isComplete(habit, date, value);
    if (value !== undefined || skip !== null) said = true;
    if (!complete && skip === PAUSED) continue;
    counted += 1;
    if (complete) kept += 1;
  }
  if (counted === 0) return 'off';
  if (!said) return 'unrecorded';
  const share = kept / counted;
  if (share >= 1) return 'full';
  if (share <= 0) return 'zero';
  if (share <= 1 / 3) return 'low';
  if (share <= 2 / 3) return 'mid';
  return 'high';
}
