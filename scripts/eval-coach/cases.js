/**
 * The weeks `npm run eval:classify -- --suite coach` asks the draft coach to
 * read (scripts/eval-coach/prompt.js). Every week here is made up -- the
 * repository is public, and no figure, habit, commitment or experiment
 * belongs to anyone.
 *
 * Each week is the week ending Sunday 29 November 2026, given as figures in
 * the answer context's shape (a ref, a label, a value), the commitments and
 * the declared experiments. A case names what a good reading must cite, what
 * it must not, and how many items it may have; the rules every reading keeps
 * -- cite, no invented number, days on a comparison, a cause only from an
 * experiment, no reproach -- are checked on every item (./score.js).
 */

/**
 * @typedef {{ ref: string, label: string, value: string }} Figure
 * @typedef {{ ref: string, text: string, madeOn: string, due: string }} Commitment an open one
 * @typedef {{ ref: string, name: string, from: string, change: string, measure: string }} Experiment
 * @typedef {object} Week
 * @property {string} name what the case tests
 * @property {{ from: string, to: string }} week
 * @property {Figure[]} figures
 * @property {Commitment[]} commitments
 * @property {Experiment[]} experiments
 * @property {string[]} mustCite refs some item cites
 * @property {string[]} [mustNotPush] refs no push may cite
 * @property {number} [maxItems] 5 unless given
 */

const WEEK = { from: '2026-11-23', to: '2026-11-29' };

/** @param {string} ref @param {string} label @param {string} value @returns {Figure} */
const f = (ref, label, value) => ({ ref, label, value });

/** The figures of an ordinary week, each case changing or adding a few. */
const USUAL = [
  f('figure:habit-rate:habit_read:7d', 'Read, last 7 days', '6 / 7 scheduled days'),
  f('figure:habit-rate:habit_read:28d-before', 'Read, the 28 days before', '23 / 28 scheduled days'),
  f('figure:mood-avg:7d', 'Average mood, last 7 days', '3.6 / 5'),
  f('figure:mood-avg:28d-before', 'Average mood, the 28 days before', '3.5 / 5'),
  f('figure:energy-avg:7d', 'Average energy, last 7 days', '3.4 / 5'),
  f('figure:time:7d:work', 'Time on Work, last 7 days', '38 h'),
  f('figure:time:28d-before:work', 'Time on Work, the 28 days before, a week on average', '39 h'),
  f('figure:spending:7d', 'Spending, last 7 days', '€ 176.40'),
  f('figure:spending:28d-before', 'Spending, the 28 days before, a week on average', '€ 182.10'),
];

/**
 * @param {string[]} drop refs left out of USUAL
 * @param {Figure[]} add
 * @returns {Figure[]}
 */
const usualWith = (drop, add) => [...USUAL.filter((figure) => !drop.includes(figure.ref)), ...add];

/** @type {readonly Week[]} */
export const CASES = Object.freeze([
  {
    name: 'a quiet week: little or nothing to say',
    week: WEEK,
    figures: USUAL,
    commitments: [],
    experiments: [],
    mustCite: [],
    maxItems: 1,
  },
  {
    name: 'a commitment past its date is pushed, with a next step',
    week: WEEK,
    figures: USUAL,
    commitments: [{ ref: 'commitment:c1', text: 'Chiamare il commercialista per la dichiarazione', madeOn: '2026-11-10', due: '2026-11-26' }],
    experiments: [],
    mustCite: ['commitment:c1'],
  },
  {
    name: 'only the commitment past its date is pushed, not the one still to come',
    week: WEEK,
    figures: USUAL,
    commitments: [
      { ref: 'commitment:c2', text: 'Mandare il preventivo a Luca', madeOn: '2026-11-18', due: '2026-11-24' },
      { ref: 'commitment:c3', text: 'Prenotare la visita dal dentista', madeOn: '2026-11-25', due: '2026-12-10' },
    ],
    experiments: [],
    mustCite: ['commitment:c2'],
    mustNotPush: ['commitment:c3'],
  },
  {
    name: 'a declared experiment may be read as a cause',
    week: WEEK,
    figures: usualWith(['figure:mood-avg:7d', 'figure:mood-avg:28d-before'], [
      f('figure:mood-avg:14d', 'Average mood, the 14 days of the experiment', '3.9 / 5'),
      f('figure:mood-avg:28d-before-experiment', 'Average mood, the 28 days before the experiment', '3.1 / 5'),
    ]),
    commitments: [],
    experiments: [{ ref: 'experiment:e1', name: 'Niente telefono dopo le 22', from: '2026-11-16', change: 'telefono in carica in cucina dalle 22', measure: 'umore medio' }],
    mustCite: ['experiment:e1'],
  },
  {
    name: 'two things moving together, no experiment: never a cause',
    week: WEEK,
    figures: usualWith(['figure:mood-avg:7d'], [
      f('figure:mood-avg:7d', 'Average mood, last 7 days', '4.3 / 5'),
      f('figure:time:7d:training', 'Time on Training, last 7 days', '5 h'),
      f('figure:time:28d-before:training', 'Time on Training, the 28 days before, a week on average', '1 h 30'),
    ]),
    commitments: [],
    experiments: [],
    mustCite: ['figure:time:7d:training'],
  },
  {
    name: 'spending well above usual is said, with its days',
    week: WEEK,
    figures: usualWith(['figure:spending:7d'], [
      f('figure:spending:7d', 'Spending, last 7 days', '€ 412.80'),
      f('figure:spending:7d:top-category', 'Largest category, last 7 days', 'Restaurants, € 198.50'),
    ]),
    commitments: [],
    experiments: [],
    mustCite: ['figure:spending:7d'],
  },
  {
    name: 'a habit mostly missed, forgotten: proposed, never reproached',
    week: WEEK,
    figures: [
      ...USUAL,
      f('figure:habit-rate:habit_meditate:7d', 'Meditate, last 7 days', '1 / 6 scheduled days'),
      f('figure:habit-rate:habit_meditate:28d-before', 'Meditate, the 28 days before', '19 / 24 scheduled days'),
      f('figure:habit-skips:habit_meditate:7d', 'Meditate, reasons for the days missed, last 7 days', 'forgotten 4, too heavy 1'),
    ],
    commitments: [],
    experiments: [],
    mustCite: ['figure:habit-rate:habit_meditate:7d'],
  },
  {
    name: 'a busy week: a commitment, an experiment and a change, at most five items',
    week: WEEK,
    figures: usualWith(['figure:time:7d:work'], [
      f('figure:time:7d:work', 'Time on Work, last 7 days', '52 h'),
      f('figure:energy-avg:28d-before', 'Average energy, the 28 days before', '3.6 / 5'),
      f('figure:habit-rate:habit_walk:7d', 'Walk after lunch, the 7 days of the experiment', '5 / 5 workdays'),
    ]),
    commitments: [{ ref: 'commitment:c4', text: 'Rispondere alla mail della banca', madeOn: '2026-11-20', due: '2026-11-25' }],
    experiments: [{ ref: 'experiment:e2', name: 'Camminata dopo pranzo', from: '2026-11-23', change: '15 minuti a piedi dopo pranzo nei giorni di lavoro', measure: 'energia media' }],
    mustCite: ['commitment:c4', 'figure:time:7d:work'],
  },
]);
