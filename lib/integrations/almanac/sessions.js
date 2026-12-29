/**
 * Almanac's sessions file -- the CSV its settings download -- read as reading
 * sessions (ADR 0110). A provider in the integration layer's sense: it turns
 * an external shape into records and writes nothing. Columns are found by
 * name, so a new one or another order changes nothing.
 */

import { ORIGIN_SOURCES } from '../../../personalos.config.js';
import { parseCsvRecords } from '../../csv.js';

/** The columns it reads; the file has others. */
const COLUMNS = Object.freeze(['started_at', 'duration_s', 'title', 'file', 'document']);

/**
 * @param {string} text the file
 * @param {string} syncedAt ISO instant of this import
 * @returns {{ sessions: object[], skipped: number }} `skipped` the sessions of no length
 * @throws {Error} naming the missing column, or the line that cannot be read
 */
export function readAlmanacSessions(text, syncedAt) {
  const [header, ...rows] = parseCsvRecords(text);
  const names = (header?.cells ?? []).map((name) => name.trim());
  const missing = COLUMNS.filter((name) => !names.includes(name));
  if (missing.length > 0) throw new Error('This is not an Almanac sessions file: it has no ' + missing.join(', '));

  /** @type {object[]} */
  const sessions = [];
  let skipped = 0;
  for (const { line, cells } of rows) {
    const cell = (/** @type {string} */ name) => (cells[names.indexOf(name)] ?? '').trim();
    const startedAt = cell('started_at');
    // The zone must be said: an instant without one would be read in the machine's.
    if (!/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:\d{2})$/.test(startedAt) || Number.isNaN(Date.parse(startedAt))) {
      throw new Error('Line ' + line + ': started_at is not an instant');
    }
    if (!/^\d+$/.test(cell('duration_s'))) throw new Error('Line ' + line + ': duration_s is not a whole number of seconds');
    const document = cell('document');
    if (document === '') throw new Error('Line ' + line + ': document is empty');
    const seconds = Number(cell('duration_s'));
    if (seconds === 0) {
      skipped += 1;
      continue;
    }
    sessions.push({
      startedAt,
      seconds,
      book: cell('title') || cell('file') || document,
      origin: { source: ORIGIN_SOURCES.almanac, externalId: startedAt + '#' + document, syncedAt, sourceUpdatedAt: null },
    });
  }
  return { sessions, skipped };
}
