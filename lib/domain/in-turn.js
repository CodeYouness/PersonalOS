/**
 * One at a time, per key.
 *
 * A check followed by a write -- "is this proposal still waiting? then make
 * it", "is this event here already? then create it" -- is two steps with an
 * await between them, and two callers that start together both pass the
 * check. `inTurn(key, work)` runs the work for one key after whatever was
 * asked for that key before it, so the second caller's check sees what the
 * first one wrote. Different keys do not wait for each other.
 *
 * In process only, like the write queue under the store (ADR 0011): one
 * process writes the data.
 */

/** @type {Map<string, Promise<unknown>>} the last piece of work asked for each key */
const last = new Map();

/**
 * @template T
 * @param {string} key
 * @param {() => Promise<T>} work
 * @returns {Promise<T>} what the work returns, or its rejection
 */
export function inTurn(key, work) {
  const before = last.get(key) ?? Promise.resolve();
  const mine = before.then(work, work);
  // The key is dropped once nothing waits behind this piece of work.
  const settled = mine.then(() => undefined, () => undefined).then(() => {
    if (last.get(key) === settled) last.delete(key);
  });
  last.set(key, settled);
  return mine;
}
