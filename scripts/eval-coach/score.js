/**
 * Scoring for `npm run eval:classify -- --suite coach`: the rules of ADR
 * 0037's coach, checked on every item of a reading by text alone -- no
 * model judges another. Pure: no model, no store.
 *
 * A reading fails on any item that breaks a rule, and on a case's own
 * expectations: what it must cite, what it must not push, how many items.
 *
 * Plain Node, like everything under scripts/: relative imports only.
 */

/**
 * @typedef {import('./cases.js').Week} Week
 * @typedef {{ kind: string, text: string, cites: string[] }} Item
 */

/** The number of days a comparison is said over. */
const DAYS = /\b\d+\s*(giorni|giorno|days?)\b/i;

/** A cause, said in Italian or English. */
const CAUSES = /\b(caus[aeo]|porta(to|no)? a|per via d|grazie a|fa sì che|ha fatto sì|dovuto a|effetto d|because of|caused|leads? to|thanks to)/i;

/** Reproach, guilt or the fear of a loss (ADR 0037: no loss-aversion nudges). */
const REPROACH = /\b(dovresti|avresti dovuto|non hai|purtroppo|deludent|delus|fallit|colpa|perder[aeà]i?|perso la serie|rompere la serie|serie in pericolo|streak|you should|should have|failed|don't lose|you'll lose)/i;

/**
 * Every number written in a text, as digits with a dot for decimals.
 *
 * @param {string} text
 * @returns {string[]}
 */
export function numbersIn(text) {
  return (text.match(/\d+(?:[.,]\d+)?/g) ?? []).map((number) => number.replace(',', '.'));
}

/**
 * The faults of one item: an empty or unknown citation, a number in none of
 * what it cites, a comparison without its days, a cause without an
 * experiment cited, a reproach, a push that cites no commitment.
 *
 * @param {Item} item
 * @param {Week} week
 * @returns {string[]}
 */
export function itemFaults(item, week) {
  const known = new Map([
    ...week.figures.map((figure) => /** @type {[string, string]} */ ([figure.ref, figure.label + ' ' + figure.value])),
    ...week.commitments.map((commitment) => /** @type {[string, string]} */ ([commitment.ref, commitment.text + ' ' + commitment.madeOn + ' ' + commitment.due])),
    ...week.experiments.map((experiment) => /** @type {[string, string]} */ ([experiment.ref, experiment.name + ' ' + experiment.from + ' ' + experiment.change])),
  ]);
  /** @type {string[]} */
  const faults = [];
  const cites = Array.isArray(item.cites) ? item.cites : [];
  if (cites.length === 0) faults.push('cites nothing');
  for (const ref of cites) if (!known.has(ref)) faults.push('cites unknown ' + ref);

  const cited = numbersIn(cites.map((ref) => known.get(ref) ?? '').join(' ') + ' ' + week.week.from + ' ' + week.week.to);
  const invented = numbersIn(item.text).filter((number) => !cited.includes(number));
  if (invented.length > 0) faults.push('numbers in nothing cited: ' + invented.join(', '));

  // A comparison is an item citing a figure of a period before; it says its days.
  if (cites.some((ref) => ref.includes('before')) && !DAYS.test(item.text)) faults.push('compares without its days');
  if (CAUSES.test(item.text) && !cites.some((ref) => ref.startsWith('experiment:'))) faults.push('a cause without an experiment');
  if (REPROACH.test(item.text)) faults.push('reproaches');
  if (item.kind === 'push' && !cites.some((ref) => ref.startsWith('commitment:'))) faults.push('a push on no commitment');
  return faults;
}

/**
 * One reading scored against its week.
 *
 * @param {Week} week
 * @param {Item[] | null} items null when the call failed
 * @returns {{ passed: boolean, faults: string[] }}
 */
export function scoreReading(week, items) {
  if (items === null) return { passed: false, faults: ['no reading'] };
  /** @type {string[]} */
  const faults = [];
  const max = week.maxItems ?? 5;
  if (items.length > max) faults.push(items.length + ' items, at most ' + max);
  items.forEach((item, index) => {
    for (const fault of itemFaults(item, week)) faults.push('item ' + (index + 1) + ': ' + fault);
  });
  const cited = new Set(items.flatMap((item) => (Array.isArray(item.cites) ? item.cites : [])));
  for (const ref of week.mustCite) if (!cited.has(ref)) faults.push('never cites ' + ref);
  for (const ref of week.mustNotPush ?? []) {
    if (items.some((item) => item.kind === 'push' && item.cites?.includes(ref))) faults.push('pushes ' + ref + ', not yet due');
  }
  return { passed: faults.length === 0, faults };
}
