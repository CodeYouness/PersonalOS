/**
 * A day's reading, derived from the imported sessions (ADR 0105).
 */

import { toDayKey } from '../dates.js';

/**
 * How long was read on a day, in whole minutes, or null when no session says
 * anything: reading that was not imported is unknown, not zero. A session
 * counts for the day it started, in the user's timezone. The seconds are
 * added before rounding, and a day with any reading says at least a minute.
 *
 * @param {readonly import('../types.js').ReadingSession[]} sessions
 * @param {string} dayKey
 * @returns {number | null}
 */
export function readingMinutesOn(sessions, dayKey) {
  let seconds = 0;
  for (const session of sessions) {
    if (toDayKey(new Date(session.startedAt)) === dayKey) seconds += session.seconds;
  }
  return seconds === 0 ? null : Math.max(1, Math.round(seconds / 60));
}
