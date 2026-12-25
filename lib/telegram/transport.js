/**
 * The one place a request to Telegram is made (ADR 0064). The Bot API over
 * HTTPS: `getUpdates`, a long poll that the server holds open until
 * something arrives, `sendMessage`, `editMessageText` and
 * `answerCallbackQuery` for a message with buttons (ADR 0103), and `getFile`
 * with the download that follows it, for a voice note (ADR 0094).
 *
 * The API wants the token in the address. So no error thrown here carries
 * the address or the cause it came with: a failure says the method, the
 * status and Telegram's own description, and nothing else.
 */

const API = 'https://api.telegram.org';
/** How much longer than the long poll itself a request may take. */
const SLACK_MS = 10_000;

/**
 * The buttons under a message, row by row: what each reads, and what it
 * sends back when tapped, at most 64 bytes (ADR 0103).
 *
 * @typedef {{ text: string, data: string }[][]} Keyboard
 */

/** @param {Keyboard} keyboard */
const markupOf = (keyboard) => ({ inline_keyboard: keyboard.map((row) => row.map(({ text, data }) => ({ text, callback_data: data }))) });

/**
 * @typedef {object} TelegramTransport
 * @property {(options: { offset?: number, timeoutSeconds: number }) => Promise<any[]>} getUpdates
 *   the updates from `offset` on; asking from an offset acknowledges every
 *   update below it
 * @property {(message: { chatId: number, text: string, keyboard?: Keyboard }) => Promise<number | null>} sendMessage
 *   resolves with Telegram's id of the message sent, null if it gave none
 * @property {(message: { chatId: number, messageId: number, text: string, keyboard: Keyboard }) => Promise<void>} editMessage
 *   puts a new text and new buttons in a message sent before (ADR 0103)
 * @property {(tapId: string, notice: string | null) => Promise<void>} answerTap
 *   tells Telegram a tap was taken, with a short notice or none
 * @property {(fileId: string, maxBytes: number) => Promise<Uint8Array>} downloadFile
 *   the bytes of a file sent to the bot; refused, with a status, when Telegram
 *   says it is larger than `maxBytes`
 */

/** How long a voice note may take to download. */
const DOWNLOAD_MS = 60_000;

/** A failed call, with Telegram's status when it answered. */
export class TelegramError extends Error {
  /**
   * @param {string} message
   * @param {number | null} status
   */
  constructor(message, status) {
    super(message);
    this.name = 'TelegramError';
    this.status = status;
  }
}

/**
 * Whether a failed call got no answer at all, so a wait may cure it. One
 * Telegram answered, whatever it said, is not tried again.
 *
 * @param {unknown} error
 * @returns {boolean}
 */
export function isUnreachable(error) {
  return error instanceof TelegramError && error.status === null;
}

/**
 * @param {{ token: string, fetch?: typeof globalThis.fetch }} options
 * @returns {TelegramTransport}
 */
export function makeTelegramTransport({ token, fetch = globalThis.fetch }) {
  /**
   * @param {string} method
   * @param {Record<string, unknown>} body
   * @param {number} timeoutMs
   * @returns {Promise<any>} the `result` of the answer
   */
  async function call(method, body, timeoutMs) {
    let response;
    let answer;
    try {
      response = await fetch(API + '/bot' + token + '/' + method, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      answer = await response.json();
    } catch {
      // The cause names the address, and the address holds the token.
      throw new TelegramError('Telegram ' + method + ' could not be reached', null);
    }
    if (!response.ok || answer?.ok !== true) {
      const said = typeof answer?.description === 'string' ? answer.description : 'no description';
      throw new TelegramError('Telegram ' + method + ' failed (' + response.status + '): ' + said, response.status);
    }
    return answer.result;
  }

  return {
    async getUpdates({ offset, timeoutSeconds }) {
      const result = await call(
        'getUpdates',
        { ...(offset === undefined ? {} : { offset }), timeout: timeoutSeconds, allowed_updates: ['message', 'callback_query'] },
        timeoutSeconds * 1000 + SLACK_MS
      );
      if (!Array.isArray(result)) throw new TelegramError('Telegram getUpdates answered something that is not a list', null);
      return result;
    },

    async sendMessage({ chatId, text, keyboard }) {
      const sent = await call('sendMessage', { chat_id: chatId, text, ...(keyboard === undefined ? {} : { reply_markup: markupOf(keyboard) }) }, SLACK_MS);
      return Number.isInteger(sent?.message_id) ? sent.message_id : null;
    },

    async editMessage({ chatId, messageId, text, keyboard }) {
      await call('editMessageText', { chat_id: chatId, message_id: messageId, text, reply_markup: markupOf(keyboard) }, SLACK_MS);
    },

    async answerTap(tapId, notice) {
      await call('answerCallbackQuery', { callback_query_id: tapId, ...(notice === null ? {} : { text: notice }) }, SLACK_MS);
    },

    async downloadFile(fileId, maxBytes) {
      const file = await call('getFile', { file_id: fileId }, SLACK_MS);
      const filePath = file?.file_path;
      if (typeof filePath !== 'string' || filePath === '' || filePath.includes('..')) {
        throw new TelegramError('Telegram getFile gave no path to download', 400);
      }
      if (Number.isInteger(file.file_size) && file.file_size > maxBytes) {
        throw new TelegramError('Telegram file is larger than ' + maxBytes + ' bytes', 413);
      }
      let response;
      let bytes;
      try {
        response = await fetch(API + '/file/bot' + token + '/' + filePath, { signal: AbortSignal.timeout(DOWNLOAD_MS) });
        bytes = response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
      } catch {
        // The cause names the address, and the address holds the token.
        throw new TelegramError('Telegram file could not be downloaded', null);
      }
      if (bytes === null) throw new TelegramError('Telegram file download failed (' + response.status + ')', response.status);
      if (bytes.byteLength > maxBytes) throw new TelegramError('Telegram file is larger than ' + maxBytes + ' bytes', 413);
      return bytes;
    },
  };
}
