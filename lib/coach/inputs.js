/**
 * Everything one weekly reading is built from, read through the store and
 * nowhere else (rule 1), with the Review screen's own derivations: the week's
 * figures and the week before's (`weekFigures`), the if-then commitments due
 * today, the experiments that touch the week, and what was already kept or
 * discarded about it (ADR 0091). Reads only.
 */

import { shiftDayKey } from '../domain/dates.js';
import { commitmentsDue } from '../domain/derive/commitments.js';
import { experimentsForWeek } from '../domain/derive/experiments.js';
import { BASELINE_WEEKS, weekFigures } from '../domain/derive/week.js';
import {
  getCaptures,
  getCommitmentsWithGoals,
  getDailyLogs,
  getExperiments,
  getGoals,
  getInsights,
  getJournalEntries,
  getProfile,
  getRefundPairs,
  getTasks,
  getTransactions,
} from '../store.js';
import { readingWeek } from './week.js';

/**
 * @param {string} from the week's Monday
 * @param {string} today
 * @returns {Promise<{
 *   input: ReturnType<typeof readingWeek>,
 *   said: { kept: string[], discarded: string[] },
 * }>}
 */
export async function readingInputs(from, today) {
  const before = shiftDayKey(from, -7);
  const lastDay = shiftDayKey(from, 6);
  const [profile, dailyLogs, tasks, goals, journalEntries, transactions, captures, refunds, pairs, experiments, insights] =
    await Promise.all([
      getProfile(),
      // The week before the one before is read for its habits' "before".
      getDailyLogs(shiftDayKey(before, -7), lastDay),
      getTasks(),
      getGoals(),
      getJournalEntries(before, lastDay),
      // The spending baseline of the week before reaches back BASELINE_WEEKS more.
      getTransactions({ from: shiftDayKey(before, -7 * BASELINE_WEEKS), to: lastDay }),
      getCaptures(),
      getRefundPairs(),
      getCommitmentsWithGoals(),
      getExperiments(),
      getInsights({ week: from }),
    ]);
  const shared = { profile, dailyLogs, tasks, goals, journalEntries, transactions, refunds, captures, today };
  const input = readingWeek({
    figures: weekFigures({ ...shared, from }),
    before: weekFigures({ ...shared, from: before }),
    commitments: commitmentsDue(pairs, goals, today),
    experiments: experimentsForWeek(experiments, { from, to: lastDay }),
    today,
  });
  return {
    input,
    said: {
      kept: insights.filter((insight) => insight.status === 'kept').map((insight) => insight.text),
      discarded: insights.filter((insight) => insight.status === 'discarded').map((insight) => insight.text),
    },
  };
}
