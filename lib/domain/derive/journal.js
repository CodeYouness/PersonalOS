/**
 * The Journal's reading side (ADR 0078): which recent days have something
 * written, so a day can be found again without stepping back one at a time.
 * Pure: handed the entries the store holds, nothing stored (rule 6).
 */

/**
 * @typedef {object} JournalDay
 * @property {string} date day key
 * @property {number} count entries on that day
 * @property {string} opening the first words of its earliest entry, whole
 *   words, at most `openingChars` characters, "…" when cut
 */

/**
 * The days with at least one entry, newest first, each with how many and how
 * the day's first entry opens. A day with nothing written is not listed: it
 * has nothing to reread.
 *
 * @param {import('../types.js').JournalEntry[]} entries
 * @param {{ openingChars?: number }} [options]
 * @returns {JournalDay[]}
 */
export function journalDays(entries, { openingChars = 80 } = {}) {
  /** @type {Map<string, import('../types.js').JournalEntry[]>} */
  const byDay = new Map();
  for (const entry of entries) byDay.set(entry.date, [...(byDay.get(entry.date) ?? []), entry]);
  return [...byDay]
    .sort(([left], [right]) => (left < right ? 1 : left > right ? -1 : 0))
    .map(([date, dayEntries]) => {
      const first = [...dayEntries].sort((left, right) => (left.saidAt < right.saidAt ? -1 : left.saidAt > right.saidAt ? 1 : 0))[0];
      return { date, count: dayEntries.length, opening: opening(first.text, openingChars) };
    });
}

/**
 * @param {string} text
 * @param {number} max
 */
function opening(text, max) {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max + 1);
  const space = cut.lastIndexOf(' ');
  return (space > 0 ? cut.slice(0, space) : flat.slice(0, max)).replace(/[\s.,;:!?-]+$/, '') + '…';
}
