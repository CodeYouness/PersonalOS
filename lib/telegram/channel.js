/**
 * The Telegram channel (ADR 0064): the loop that listens to the bot, and the
 * only code that decides what is read from an update and what is said back.
 *
 * It owns no transport, no handler and no clock: they are arguments, so a
 * test drives it against a fake Telegram, and the real wiring
 * (lib/telegram/start.js) is the only place that names the token.
 *
 * ## One chat
 *
 * An update is read only as far as its chat id. Anything that is not a
 * message from the one chat is dropped there: no reply, no log line, nothing
 * of its content read or kept. It is still acknowledged, or Telegram would
 * deliver it for ever.
 *
 * ## Handled first, acknowledged after
 *
 * Telegram has no "acknowledge" call: asking for updates from an offset
 * drops every update below it. So an update is handled, and only the next
 * request moves the offset past it. A process that dies in between gets the
 * update again.
 *
 * The update id is therefore the key of a message, and `handle` must be safe
 * to call twice with the same one: whatever it files, it files once per
 * `updateId` (a capture's `clientId`, ADR 0033). Within one process a
 * redelivery is recognised here and not handed over again.
 *
 * A `handle` or a send that fails leaves the update unacknowledged; the poll
 * fails, the loop backs off, and the update comes back.
 *
 * ## What `handle` is
 *
 * `async ({ updateId, text, replyTo }) => string`: given a text from the
 * chat, and the id of the message it replies to if it replies to one,
 * returns the line to answer with. Only text reaches it.
 *
 * `handleVoice`, the same for a voice note (ADR 0094): given the file's id
 * and media type, it downloads, keeps, transcribes and files it, and returns
 * the line. Without one, a voice note is answered as anything else with no
 * text -- a photo, a file, with or without a caption -- with the fixed line
 * that points to the phone Shortcut.
 *
 * `handleTap`, for a tap on a button of a message sent before (ADR 0103):
 * given what the button carries and the message's id, it files it and returns the message as it
 * now reads. The message is edited in place. Telegram refusing the edit or
 * the notice -- the same text twice, a tap gone old -- is logged and passed
 * over: what the tap said is filed, and asking again gets the same answer.
 */

import { errorMessage } from '../domain/error-message.js';
import { TELEGRAM_TEXTS } from './texts.js';
import { TelegramError } from './transport.js';

/**
 * @typedef {object} TelegramMessage
 * @property {number} updateId Telegram's id of the update: the key of the message
 * @property {string} text
 * @property {number | null} replyTo the id of the message it replies to, null when it replies to none
 */

/**
 * @typedef {object} TelegramVoice
 * @property {number} updateId Telegram's id of the update: the key of the note
 * @property {string} fileId Telegram's id of the audio, to download it
 * @property {string} mediaType as Telegram gave it, `audio/ogg` when it gave none
 * @property {number | null} replyTo the id of the message it replies to, null when it replies to none
 */

/**
 * @param {object} options
 * @param {import('./transport.js').TelegramTransport} options.transport
 * @param {number} options.chatId the one chat listened to
 * @param {(message: TelegramMessage) => Promise<string>} options.handle
 * @param {(voice: TelegramVoice) => Promise<string>} [options.handleVoice]
 * @param {(data: string, messageId: number | null) => Promise<import('./checkin.js').TapReply>} [options.handleTap]
 * @param {number} options.pollSeconds how long Telegram holds a poll open
 * @param {{ minMs: number, maxMs: number }} options.backoff the wait after a
 *   failed poll: `minMs`, doubled each time up to `maxMs`
 * @param {(ms: number) => Promise<void>} [options.sleep]
 * @param {(message: string, error?: unknown) => void} [options.log]
 */
export function createTelegramChannel({ transport, chatId, handle, handleVoice, handleTap, pollSeconds, backoff, sleep = defaultSleep, log = defaultLog }) {
  /** @type {number | undefined} the first update not yet acknowledged */
  let offset;
  /** The newest update handled by this process, so a redelivery is not handled again. */
  let lastHandled = -Infinity;
  let stopped = false;

  /**
   * A call Telegram may refuse without the update being owed again. One
   * that got no answer, was asked too often or met a server error is thrown,
   * so the update comes back.
   *
   * @param {() => Promise<void>} send
   */
  async function unlessRefused(send) {
    try {
      await send();
    } catch (error) {
      if (!(error instanceof TelegramError) || error.status === null || error.status < 400 || error.status >= 500 || error.status === 429) throw error;
      log('a tap was filed, and Telegram refused to show it', error);
    }
  }

  /** @param {any} tap a callback query from the one chat */
  async function handleOneTap(tap) {
    const messageId = Number.isInteger(tap.message.message_id) ? tap.message.message_id : null;
    const reply = handleTap !== undefined && typeof tap.data === 'string' ? await handleTap(tap.data, messageId) : null;
    if (reply !== null && reply.text !== null && messageId !== null) {
      const { text, keyboard } = reply;
      await unlessRefused(() => transport.editMessage({ chatId, messageId, text, keyboard }));
    }
    await unlessRefused(() => transport.answerTap(tap.id, reply?.notice ?? null));
  }

  /** @param {any} update */
  async function handleOne(update) {
    if (update?.callback_query?.message?.chat?.id === chatId) return handleOneTap(update.callback_query);
    // Read as far as the chat, and no further unless it is the one.
    if (update?.message?.chat?.id !== chatId) return;
    const text = update.message.text;
    const voice = update.message.voice;
    const reply = typeof text === 'string' && text.trim() !== ''
      ? await handle({ updateId: update.update_id, text, replyTo: replyTargetOf(update.message) })
      : handleVoice !== undefined && typeof voice?.file_id === 'string'
        ? await handleVoice({
          updateId: update.update_id,
          fileId: voice.file_id,
          mediaType: typeof voice.mime_type === 'string' ? voice.mime_type : 'audio/ogg',
          replyTo: replyTargetOf(update.message),
        })
        : TELEGRAM_TEXTS.notText;
    await transport.sendMessage({ chatId, text: reply });
  }

  /**
   * One request for updates, each handled in order. Rejects when the request,
   * a handler or a send fails; what was not handled stays with Telegram.
   *
   * @returns {Promise<void>}
   */
  async function pollOnce() {
    const updates = await transport.getUpdates({ offset, timeoutSeconds: pollSeconds });
    for (const update of updates) {
      const id = update?.update_id;
      if (!Number.isInteger(id)) continue;
      if (id > lastHandled) {
        await handleOne(update);
        lastHandled = id;
      }
      offset = id + 1;
    }
  }

  return {
    pollOnce,

    /**
     * Polls until stopped. Never rejects: a lost connection, a refused
     * request or a failing handler is logged, waited out and tried again.
     *
     * @returns {Promise<void>}
     */
    async run() {
      let wait = backoff.minMs;
      while (!stopped) {
        try {
          await pollOnce();
          wait = backoff.minMs;
        } catch (error) {
          log('poll failed, trying again in ' + wait + ' ms', error);
          await sleep(wait);
          wait = Math.min(wait * 2, backoff.maxMs);
        }
      }
    },

    /** Ends the loop after the poll in flight. */
    stop() {
      stopped = true;
    },
  };
}

/**
 * The id of the message a message replies to, and nothing else of it.
 *
 * @param {any} message
 * @returns {number | null}
 */
function replyTargetOf(message) {
  const id = message.reply_to_message?.message_id;
  return Number.isInteger(id) ? id : null;
}

/** @param {number} ms */
function defaultSleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms).unref();
  });
}

/**
 * @param {string} message
 * @param {unknown} [error]
 */
function defaultLog(message, error) {
  console.error('[telegram] ' + message + (error === undefined ? '' : ': ' + errorMessage(error)));
}
