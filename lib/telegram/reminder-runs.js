/**
 * Which Telegram message is an evening reminder, and of which day (ADR 0068,
 * ADR 0105), kept in the run log. It reaches no model, so the check-in's
 * taps may use it (rule 3).
 */

import { today } from '../domain/dates.js';
import { getRuns, recordRun } from '../store.js';

/** The schedule whose runs say which message was a reminder, and of which day. */
const REMINDER = 'evening-reminder';

/**
 * The day the reminder with this message id was about, or null when the
 * message was not a reminder still in the run log.
 *
 * @param {number | null} messageId
 * @returns {Promise<string | null>}
 */
export async function reminderDayOf(messageId) {
  if (messageId === null) return null;
  const run = (await getRuns({ schedule: REMINDER })).find((entry) => entry.messageId === messageId);
  return run?.about ?? null;
}

/**
 * A tap proves its message arrived. When the send never heard Telegram's
 * answer no run knows that message, so one is recorded here: the job then
 * sends no second reminder, and a reply to the message is still the day's.
 *
 * Only for today. The newest run is what the schedule's next slot is
 * measured from, and a tap on an older evening's message must not cost
 * tonight its reminder.
 *
 * @param {string} day the day the tapped button carries
 * @param {number} messageId
 * @returns {Promise<void>}
 */
export async function confirmReminder(day, messageId) {
  if (day !== today() || (await reminderDayOf(messageId)) !== null) return;
  await recordRun({
    schedule: REMINDER,
    startedBy: 'telegram',
    engine: 'script',
    startedAt: new Date().toISOString(),
    durationMs: 0,
    outcome: 'ok',
    about: day,
    messageId,
  });
}
