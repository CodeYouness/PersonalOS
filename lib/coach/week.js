/**
 * What the weekly reading is given (ADR 0091): the week as figures, each a
 * ref, a label and a value, built from the Review screen's own derivation
 * (`weekFigures`), so the coach and the screen never disagree on a number;
 * the if-then commitments that came due; the experiments that touch the
 * week. Never the journal: the coach reads it only on your command (ADR
 * 0037).
 *
 * A commitment and an experiment go to the model under a short ref --
 * `commitment:1`, `experiment:1` -- that `refs` maps back to its record, so
 * the model copies a short string rather than a uuid, and the rules can tell
 * what a ref is by its prefix (lib/coach/rules.js).
 *
 * Every comparison figure names its days in its label ("the 7 days before"),
 * so the reading can say them. Numbers carry no thousands separator, so the
 * rule that a number must come from what is cited can find them.
 *
 * Pure, plain Node: relative imports only.
 */

import { daysBetween, toDayKey } from '../domain/dates.js';
import { timeAreaLabel } from '../domain/day-time.js';
import { lastDayOf } from '../domain/derive/experiments.js';
import { slippedSince } from '../domain/derive/commitments.js';
import { formatDayReading, formatMinutes } from '../domain/format.js';

/**
 * @typedef {import('./prompt.js').ReadingWeek} ReadingWeek
 * @typedef {import('./prompt.js').ReadingFigure} ReadingFigure
 * @typedef {{ ref: string, label: string }} CitedRecord what a ref the reading
 *   may cite stands for: the record's own ref, or the figure's, and its words
 */

/**
 * Money in minor units as the reading reads it: "€ 1234.50", no grouping.
 * Integer arithmetic only.
 *
 * @param {number} minor
 * @returns {string}
 */
export function readingEuros(minor) {
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(Math.round(minor));
  return '€ ' + sign + String(Math.floor(abs / 100)) + '.' + String(abs % 100).padStart(2, '0');
}

/**
 * @param {number} count
 * @returns {string}
 */
function days(count) {
  return String(count) + (count === 1 ? ' day' : ' days');
}

/**
 * The reading's input, and what each ref it may cite stands for.
 *
 * @param {{
 *   figures: import('../domain/derive/week.js').WeekFigures,
 *   before: import('../domain/derive/week.js').WeekFigures,
 *   commitments: import('../domain/derive/commitments.js').DueCommitment[],
 *   experiments: import('../domain/types.js').Experiment[],
 *   today: string,
 * }} inputs `figures`: the week read; `before`: the week before it, whole;
 *   `commitments`: the ones due today; `experiments`: those touching the week
 * @returns {{ week: ReadingWeek, refs: Map<string, CitedRecord> }}
 */
export function readingWeek({ figures, before, commitments, experiments, today }) {
  const span = figures.from + ' to ' + figures.to + ' (' + days(figures.days.length) + ')';
  const beforeSpan = 'the ' + days(before.days.length) + ' before';
  /** @type {ReadingFigure[]} */
  const list = [];
  /** @param {string} ref @param {string} label @param {string} value */
  const add = (ref, label, value) => list.push({ ref, label, value });

  for (const row of figures.habits) {
    add('figure:habit-rate:' + row.habit.id + ':week', row.habit.label + ', ' + span, row.complete + ' / ' + row.scheduled + ' scheduled days');
    if (row.previous !== null) {
      add(
        'figure:habit-rate:' + row.habit.id + ':week-before',
        row.habit.label + ', ' + beforeSpan,
        row.previous.complete + ' / ' + row.previous.scheduled + ' scheduled days'
      );
    }
  }

  for (const [field, name] of /** @type {const} */ ([['mood', 'mood'], ['energy', 'energy']])) {
    const now = figures[field];
    const then = before[field];
    if (now.mean !== null && now.days !== null) {
      add('figure:' + field + '-avg:week', 'Average ' + name + ', ' + span, formatDayReading(now.mean) + ' / 5, from ' + days(now.days) + ' given');
    }
    if (then.mean !== null && then.days !== null) {
      add('figure:' + field + '-avg:week-before', 'Average ' + name + ', ' + beforeSpan, formatDayReading(then.mean) + ' / 5, from ' + days(then.days) + ' given');
    }
  }

  if (figures.time !== null) {
    for (const [area, minutes] of Object.entries(figures.time.byArea)) {
      add('figure:time:week:' + area, 'Time on ' + timeAreaLabel(area) + ', ' + span + ', over ' + days(figures.time.declaredDays) + ' declared', formatMinutes(minutes));
    }
  }
  if (before.time !== null) {
    for (const [area, minutes] of Object.entries(before.time.byArea)) {
      add('figure:time:week-before:' + area, 'Time on ' + timeAreaLabel(area) + ', ' + beforeSpan + ', over ' + days(before.time.declaredDays) + ' declared', formatMinutes(minutes));
    }
  }

  if (figures.spending.total !== null) add('figure:spending:week', 'Spending, ' + span, readingEuros(figures.spending.total));
  const baseline = figures.spending.baseline;
  if (baseline.mean !== null) {
    add(
      'figure:spending:weeks-before',
      'Spending a week on average, the ' + days(28) + ' before, from the ' + baseline.weeks + ' of those 4 weeks that had spending',
      readingEuros(baseline.mean)
    );
  }
  if (figures.tasks.overdue.length > 0) add('figure:tasks-overdue:today', 'Tasks overdue as of ' + today, String(figures.tasks.overdue.length));

  /** @type {Map<string, CitedRecord>} */
  const refs = new Map(list.map((figure) => [figure.ref, { ref: figure.ref, label: figure.label + ': ' + figure.value }]));

  const commitmentItems = commitments.map(({ commitment, goal }, index) => {
    const ref = 'commitment:' + (index + 1);
    const text = 'If ' + commitment.when + ', then ' + commitment.action + ' (goal: ' + goal.name + ')';
    refs.set(ref, { ref: commitment.id, label: text });
    return {
      ref,
      text,
      madeOn: toDayKey(new Date(commitment.createdAt)),
      due: slippedSince(goal, today) ?? today,
    };
  });

  const experimentItems = experiments.map((experiment, index) => {
    const ref = 'experiment:' + (index + 1);
    const last = lastDayOf(experiment);
    refs.set(ref, { ref: experiment.id, label: experiment.change + ', ' + experiment.from + ' to ' + last });
    return {
      ref,
      name: experiment.change,
      from: experiment.from,
      to: last,
      days: daysBetween(experiment.from, last) + 1,
      change: experiment.change,
      measure: experiment.measure,
    };
  });

  return {
    week: { week: { from: figures.from, to: figures.to }, figures: list, commitments: commitmentItems, experiments: experimentItems },
    refs,
  };
}
