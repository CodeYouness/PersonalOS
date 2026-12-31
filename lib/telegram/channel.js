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
 * ## An update never holds the channel for good (ADR 0106)
 *
 * Telegram keeps an unacknowledged update for a day, and every update after
 * it waits behind it. So three things bound what one update can cost:
 *
 * - **A reply is worked out once.** What `handle` answered is kept until it
 *   is sent: a send that failed is tried again with the same words, and the
 *   handler -- which may have asked the model -- is not called a second time.
 * - **A reply Telegram refuses is passed over.** A 4xx other than "too many
 *   requests" will be refused again whenever it is asked: it is logged and
 *   the update acknowledged, as for a tap. A reply longer than one message
 *   holds is sent as several.
 * - **An update that keeps failing is given up on.** After `maxTries` tries
 *   that failed for a reason other than Telegram being out of reach, the
 *   chat is told once, in a fixed line, and the update is acknowledged. While
 *   Telegram cannot be reached nothing is counted: waiting cures that.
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
 * `handleForm`, for the check-in form's answers (ADR 0111): given what the form
 * sent, it files it and returns the line with the address of a fresh form.
 * `handle` may return the same pair. Telegram refusing that button does not
 * cost the reply: the line is sent without it.
 *
 * `handleTap`, for a tap on a button of a message sent before (ADR 0103):
 * given what the button carries and the message's id, it files it and returns the message as it
 * now reads. The message is edited in place. Telegram refusing the edit or
 * the notice -- the same text twice, a tap gone old -- is logged and passed
 * over: what the tap said is filed, and asking again gets the same answer.
 */

import { errorMessage } from '../domain/error-message.js';
import { resolveSaidAt } from '../domain/said-at.js';
import { TELEGRAM_TEXTS } from './texts.js';
import { TelegramError } from './transport.js';

/** The longest text Telegram takes in one message: its limit, not ours. */
export const MESSAGE_MAX_CHARS = 4096;

/**
 * A reply as the messages it takes: one when it fits, else cut at the last
 * line break that fits -- or, in a line longer than a message, the last
 * space, or the limit itself. The break a cut is made at is dropped.
 *
 * @param {string} text
 * @param {number} [max]
 * @returns {string[]}
 */
export function messagesOf(text, max = MESSAGE_MAX_CHARS) {
  /** @type {string[]} */
  const parts = [];
  let rest = text;
  while (rest.length > max) {
    const window = rest.slice(0, max + 1);
    let at = window.lastIndexOf('\n');
    if (at <= 0) at = window.lastIndexOf(' ');
    const cutAtBreak = at > 0;
    if (!cutAtBreak) at = max;
    parts.push(rest.slice(0, at));
    rest = rest.slice(cutAtBreak ? at + 1 : at);
  }
  parts.push(rest);
  return parts.filter((part) => part.trim() !== '');
}

/**
 * When a message was sent: Telegram's `date`, in seconds, as an instant.
 * The channel reads a message when the Mac is awake, which can be hours
 * later, and the day a sentence belongs to is the day it was said
 * (ADR 0033). Null -- which the handlers read as now -- when the date is
 * missing, not a number, or ahead of this clock by more than drift.
 *
 * @param {any} message
 * @returns {string | null}
 */
function sentAtOf(message) {
  const seconds = message?.date;
  if (!Number.isSafeInteger(seconds) || seconds <= 0) return null;
  const instant = new Date(seconds * 1000);
  if (Number.isNaN(instant.getTime())) return null;
  const said = resolveSaidAt(instant.toISOString());
  return said.ok ? said.saidAt : null;
}

/**
 * @typedef {object} TelegramMessage
 * @property {number} updateId Telegram's id of the update: the key of the message
 * @property {string} text
 * @property {number | null} replyTo the id of the message it replies to, null when it replies to none
 * @property {string | null} [sentAt] when it was sent, as Telegram dated it; null when it gave no usable date
 */

/**
 * @typedef {object} TelegramVoice
 * @property {number} updateId Telegram's id of the update: the key of the note
 * @property {string} fileId Telegram's id of the audio, to download it
 * @property {string} mediaType as Telegram gave it, `audio/ogg` when it gave none
 * @property {number | null} replyTo the id of the message it replies to, null when it replies to none
 * @property {string | null} [sentAt] when it was sent, as Telegram dated it; null when it gave no usable date
 */

/**
 * @param {object} options
 * @param {import('./transport.js').TelegramTransport} options.transport
 * @param {number} options.chatId the one chat listened to
 * @param {(message: TelegramMessage) => Promise<string | import('./form.js').FormReply>} options.handle
 * @param {(form: { updateId: number, data: string }) => Promise<import('./form.js').FormReply>} [options.handleForm]
 * @param {(voice: TelegramVoice) => Promise<string>} [options.handleVoice]
 * @param {(data: string, messageId: number | null) => Promise<import('./checkin.js').TapReply>} [options.handleTap]
 * @param {number} options.pollSeconds how long Telegram holds a poll open
 * @param {number} [options.maxTries] how many failed tries an update gets
 *   before it is given up on (ADR 0106)
 * @param {{ minMs: number, maxMs: number }} options.backoff the wait after a
 *   failed poll: `minMs`, doubled each time up to `maxMs`
 * @param {(ms: number) => Promise<void>} [options.sleep]
 * @param {(message: string, error?: unknown) => void} [options.log]
 */
export function createTelegramChannel({ transport, chatId, handle, handleVoice, handleTap, handleForm, pollSeconds, backoff, maxTries = 5, sleep = defaultSleep, log = defaultLog }) {
  /** @type {number | undefined} the first update not yet acknowledged */
  let offset;
  /** The newest update handled by this process, so a redelivery is not handled again. */
  let lastHandled = -Infinity;
  let stopped = false;
  /** @type {Map<number, { messages: string[], formUrl: string | null }>} the messages of a reply worked out and not all sent yet, by update */
  const unsent = new Map();
  /** @type {Map<number, number>} the tries that failed, by update */
  const failed = new Map();

  /**
   * Whether a failure will not be cured by trying again: Telegram answered,
   * and said no. One that got no answer, was asked too often or met a
   * server error is not.
   *
   * @param {unknown} error
   */
  const isRefusal = (error) => error instanceof TelegramError && error.status !== null && error.status >= 400 && error.status < 500 && error.status !== 429;

  /**
   * A call Telegram may refuse without the update being owed again.
   * Anything else is thrown, so the update comes back.
   *
   * @param {() => Promise<unknown>} send
   * @param {string} [what] what the log says was refused
   */
  async function unlessRefused(send, what = 'a tap was filed, and Telegram refused to show it') {
    try {
      await send();
    } catch (error) {
      if (!isRefusal(error)) throw error;
      log(what, error);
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
    const id = update.update_id;
    let owed = unsent.get(id);
    if (owed === undefined) {
      const text = update.message.text;
      const voice = update.message.voice;
      const form = update.message.web_app_data?.data;
      const reply = handleForm !== undefined && typeof form === 'string'
        ? await handleForm({ updateId: id, data: form })
        : typeof text === 'string' && text.trim() !== ''
        ? await handle({ updateId: id, text, replyTo: replyTargetOf(update.message), sentAt: sentAtOf(update.message) })
        : handleVoice !== undefined && typeof voice?.file_id === 'string'
          ? await handleVoice({
            updateId: id,
            fileId: voice.file_id,
            mediaType: typeof voice.mime_type === 'string' ? voice.mime_type : 'audio/ogg',
            replyTo: replyTargetOf(update.message),
            sentAt: sentAtOf(update.message),
          })
          : TELEGRAM_TEXTS.notText;
      // Kept until sent: a send that fails is tried again with these words,
      // and the handler is not asked a second time.
      owed = typeof reply === 'string' ? { messages: messagesOf(reply), formUrl: null } : { messages: messagesOf(reply.text), formUrl: reply.formUrl };
      unsent.set(id, owed);
    }
    while (owed.messages.length > 0) {
      const [text] = owed.messages;
      const { formUrl } = owed;
      if (formUrl !== null) {
        try {
          await transport.sendMessage({ chatId, text, formUrl });
          owed.messages.shift();
        } catch (error) {
          if (!isRefusal(error)) throw error;
          log('Telegram refused the form\'s button, the reply goes without it', error);
        }
        owed.formUrl = null;
        continue;
      }
      await unlessRefused(() => transport.sendMessage({ chatId, text }), 'a message was handled, and Telegram refused its reply');
      owed.messages.shift();
    }
  }

  /**
   * One update, with the bound on what it may cost (ADR 0106). Rejects while
   * the update is still owed a try; resolves once it is handled or given up
   * on, and either way it may be acknowledged.
   *
   * @param {any} update
   * @param {number} id
   */
  async function handleBounded(update, id) {
    try {
      await handleOne(update);
    } catch (error) {
      // Out of reach, asked too often, a server error: waiting cures it.
      const waits = error instanceof TelegramError && !isRefusal(error);
      const tries = waits ? 0 : (failed.get(id) ?? 0) + 1;
      if (waits || tries < maxTries) {
        if (!waits) failed.set(id, tries);
        throw error;
      }
      log('update ' + id + ' failed ' + tries + ' times and was given up on', error);
      // Said once, best effort: the chat still holds what was sent.
      if (update?.message?.chat?.id === chatId) {
        await transport.sendMessage({ chatId, text: TELEGRAM_TEXTS.passedOver }).catch((sendError) => log('could not say that an update was given up on', sendError));
      }
    }
    unsent.delete(id);
    failed.delete(id);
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
        await handleBounded(update, id);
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
