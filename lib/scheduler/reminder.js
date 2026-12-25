/**
 * The evening reminder (#291, ADR 0068): at its slot, when a closed question
 * of today's check-in is still unanswered, one fixed message to the Telegram
 * chat. The message says the check-in is open and nothing about it; its two
 * buttons start the check-in there or put it off (ADR 0103).
 *
 * The run keeps the day it was about and the id of the message it sent
 * (`about`, `messageId`), so a reply to that message is filed on that day
 * (lib/telegram/handle.js) and a second reminder for the day is never sent.
 *
 * "Is the check-in done" is the read the panel uses (`questionsFor`), which
 * writes nothing; the open question never holds a check-in open, so a day
 * with every closed question answered gets no message whatever was written.
 * Dropping a reminder whose day is over is the schedule's `same-day` rule.
 *
 * A send Telegram could not be reached for is tried again, twice, after a
 * wait (ADR 0102): a Mac just woken has no network yet. Each try asks again
 * whether the day is still today and its check-in still open. A send that
 * timed out may have arrived, so a second message is possible; a missing
 * reminder is worse than a repeated one.
 */

import { RUN_REASONS } from '../../personalos.config.js';
import { toDayKey } from '../domain/dates.js';
import { errorMessage } from '../domain/error-message.js';
import { withRetries } from '../retry.js';
import { reminderKeyboard } from '../telegram/checkin.js';
import { reminderText } from '../telegram/texts.js';
import { isUnreachable } from '../telegram/transport.js';

/**
 * @param {object} options
 * @param {import('../telegram/send.js').TelegramSender | null} options.send
 *   null when the channel is off
 * @param {(day: string) => Promise<boolean>} options.isDone whether that
 *   day's check-in is done
 * @param {string | null} options.baseUrl the app's address, or null for no link
 * @param {() => Date} [options.clock] read before a new try, never for the first
 * @param {readonly number[]} [options.retryDelaysMs] one wait per new try
 * @param {(ms: number) => Promise<void>} [options.wait] a test passes one that does not wait
 * @returns {import('./scheduler.js').Job}
 */
export function makeEveningReminderJob({ send, isDone, baseUrl, clock = () => new Date(), retryDelaysMs, wait }) {
  return async ({ scheduleId, now, timezone, store }) => {
    if (send === null) return { outcome: 'skipped', reason: RUN_REASONS.notConfigured };

    const day = toDayKey(now, timezone);
    const earlier = await store.getRuns({ schedule: scheduleId });
    if (earlier.some((/** @type {import('../domain/types.js').Run} */ run) => run.outcome === 'ok' && run.about === day)) {
      return { outcome: 'skipped', reason: RUN_REASONS.alreadySent };
    }

    /** @type {unknown} the last try's failure, null before the first */
    let failure = null;
    return withRetries(
      async () => {
        // A wait can cross midnight: yesterday is never reminded of.
        if (failure !== null && toDayKey(clock(), timezone) !== day) return { outcome: 'failed', reason: errorMessage(failure) };
        if (await isDone(day)) return { outcome: 'skipped', reason: RUN_REASONS.checkinDone };
        try {
          const messageId = await send(reminderText(baseUrl), reminderKeyboard(day));
          return { outcome: 'ok', about: day, ...(messageId === null ? {} : { messageId }) };
        } catch (error) {
          failure = error;
          throw error;
        }
      },
      { isRetryable: isUnreachable, delaysMs: retryDelaysMs, wait }
    );
  };
}
