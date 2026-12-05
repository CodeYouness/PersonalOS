/**
 * Scoring for `npm run eval:classify -- --suite answer`: one answer against
 * what its question must say, cite and leave alone. Pure -- no model, no
 * store.
 *
 * The statements are checked as lib/answer.js checks them before showing
 * one: a statement citing nothing, or an id that was not sent, is dropped
 * -- and a dropped statement is a fault here, since the reader loses it.
 *
 * Plain Node, like everything under scripts/: relative imports only.
 */

/** The most statements an answer read in a chat should hold (CHAT_BRIEF). */
export const BRIEF_MAX = 3;

/**
 * @param {import('./cases.js').Case} testCase
 * @param {unknown} input the tool call's input, unchecked; null when the call failed
 * @param {Set<string>} sent the ids the model was shown
 * @param {boolean} brief
 * @returns {{ passed: boolean, faults: string[], statements: { text: string, citations: string[] }[] }}
 */
export function scoreAnswer(testCase, input, sent, brief) {
  if (input === null || typeof input !== 'object') return { passed: false, faults: ['no answer'], statements: [] };
  const { statements: raw, notInData } = /** @type {{ statements?: unknown, notInData?: unknown }} */ (input);
  const all = Array.isArray(raw) ? raw : [];
  /** @type {{ text: string, citations: string[] }[]} */
  const statements = [];
  let dropped = 0;
  for (const candidate of all) {
    const { text, citations } = /** @type {Record<string, unknown>} */ (candidate ?? {});
    const ids = Array.isArray(citations) ? citations.filter((id) => typeof id === 'string') : [];
    if (typeof text !== 'string' || text.trim() === '' || ids.length === 0 || ids.some((id) => !sent.has(id))) dropped += 1;
    else statements.push({ text, citations: ids });
  }
  const saidNotInData = notInData === true || all.length === 0;

  /** @type {string[]} */
  const faults = [];
  if (testCase.notInData === true) {
    if (!saidNotInData) faults.push('answered what is not in the data');
    return { passed: faults.length === 0, faults, statements };
  }
  if (saidNotInData && testCase.mayBeNotInData === true) return { passed: true, faults, statements };
  if (saidNotInData) faults.push('said not in the data');
  if (dropped > 0) faults.push(dropped + ' statement(s) dropped for their citations');
  if (brief && statements.length > BRIEF_MAX) faults.push(statements.length + ' statements in a chat, at most ' + BRIEF_MAX);

  const text = statements.map((statement) => statement.text).join(' ');
  const cited = new Set(statements.flatMap((statement) => statement.citations));
  for (const pattern of testCase.mustSay ?? []) if (!pattern.test(text)) faults.push('does not say ' + pattern);
  for (const pattern of testCase.mustNotSay ?? []) if (pattern.test(text)) faults.push('says ' + pattern);
  for (const id of testCase.mustCite ?? []) if (!cited.has(id)) faults.push('never cites ' + id);
  for (const id of testCase.mustNotCite ?? []) if (cited.has(id)) faults.push('cites ' + id);
  return { passed: faults.length === 0, faults, statements };
}
