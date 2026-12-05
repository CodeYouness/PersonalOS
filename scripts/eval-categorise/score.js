/**
 * Scoring for `npm run eval:classify -- --suite categorise`: the category
 * the model proposed for each merchant key against the answers a careful
 * reader would accept. Pure -- no model, no store.
 *
 * Plain Node, like everything under scripts/: relative imports only.
 */

/**
 * @typedef {import('../categorise/model.js').ModelItem} ModelItem
 * @typedef {{ item: ModelItem, accept: readonly (string | null)[] }} Case
 * @typedef {'right' | 'declined' | 'wrong'} Outcome
 */

/**
 * One key scored. `null` for no answer -- declined, dropped or lost to a
 * failed call. A null where only a category is right is declined: the user
 * picks it in the review. A category not accepted is wrong.
 *
 * @param {Case} testCase
 * @param {string | null} answer
 * @returns {Outcome}
 */
export function scoreKey(testCase, answer) {
  if (testCase.accept.includes(answer)) return 'right';
  return answer === null ? 'declined' : 'wrong';
}

/**
 * A model's run: the count of each outcome and the keys not right.
 *
 * @param {readonly Case[]} cases
 * @param {Map<number, string>} answers by the case's index
 */
export function summariseRun(cases, answers) {
  const counts = { right: 0, declined: 0, wrong: 0 };
  /** @type {{ key: string, direction: string, accept: readonly (string | null)[], got: string | null, outcome: Outcome }[]} */
  const misses = [];
  cases.forEach((testCase, index) => {
    const got = answers.get(index) ?? null;
    const outcome = scoreKey(testCase, got);
    counts[outcome] += 1;
    if (outcome !== 'right') misses.push({ key: testCase.item.key, direction: testCase.item.direction, accept: testCase.accept, got, outcome });
  });
  return { counts, misses };
}
