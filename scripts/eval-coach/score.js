/**
 * Scoring for `npm run eval:classify -- --suite coach`: the rules of ADR
 * 0037's coach, checked on every item of a reading by text alone -- no
 * model judges another. Pure: no model, no store.
 *
 * A reading fails on any item that breaks a rule, and on a case's own
 * expectations: what it must cite, what it must not push, how many items.
 *
 * The rules on one item live with the reading, which drops an item that
 * breaks one (lib/coach/rules.js); this scores the reading as a whole.
 *
 * Plain Node, like everything under scripts/: relative imports only.
 */

import { itemFaults } from '../../lib/coach/rules.js';

export { itemFaults, numbersIn } from '../../lib/coach/rules.js';

/**
 * @typedef {import('./cases.js').Week} Week
 * @typedef {{ kind: string, text: string, cites: string[] }} Item
 */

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
