/**
 * A journal day as Markdown (ADR 0088): the mirror's file for that day. The
 * store is the truth; this is a copy you can read, grep and keep with any
 * tool, rewritten whenever the day changes. Pure and plain Node.
 */

import { formatTimeInZone, isDayKey } from './dates.js';
import { dayKeyToUtcDate } from './format.js';

/** The first line of every mirrored file, so nobody mistakes it for the original. */
export const MIRROR_NOTICE = '<!-- Mirrored from PersonalOS. The journal lives in the app; edits here are overwritten. -->';

/**
 * The day's file: a heading naming the day, then each entry, oldest first,
 * under the time it was said, with its tags when it has any.
 *
 * @param {string} dayKey YYYY-MM-DD
 * @param {readonly import('./types.js').JournalEntry[]} entries the day's entries
 * @param {string} [timezone] where the times are read
 * @returns {string}
 */
export function journalDayMarkdown(dayKey, entries, timezone) {
  if (!isDayKey(dayKey)) throw new Error('not a day key: ' + JSON.stringify(dayKey));
  const heading = dayKeyToUtcDate(dayKey).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).replace(',', '');
  const ordered = [...entries].sort((a, b) => a.saidAt.localeCompare(b.saidAt) || a.id.localeCompare(b.id));
  const parts = [MIRROR_NOTICE, '', '# ' + heading];
  for (const entry of ordered) {
    parts.push('', '## ' + formatTimeInZone(new Date(entry.saidAt), timezone), '', entry.text.trim());
    if (entry.tags.length > 0) parts.push('', 'Tags: ' + entry.tags.join(', '));
  }
  return parts.join('\n') + '\n';
}

/**
 * Where a day's file sits under the mirror's folder: `YYYY/YYYY-MM-DD.md`.
 *
 * @param {string} dayKey
 * @returns {string}
 */
export function journalDayFile(dayKey) {
  return dayKey.slice(0, 4) + '/' + dayKey + '.md';
}
