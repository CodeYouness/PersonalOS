/**
 * The Telegram channel (ADR 0064) against a fake transport: one chat, an
 * update handled before it is acknowledged, a redelivery recognised by its
 * update id, a connection that fails without ending the loop. No test here
 * calls Telegram.
 */

import { describe, expect, it } from 'vitest';

import { createTelegramChannel } from '@/lib/telegram/channel.js';
import { TELEGRAM_TEXTS } from '@/lib/telegram/texts.js';
import { TelegramError } from '@/lib/telegram/transport.js';

const MINE = 1001;
const OTHER = 2002;
/** What the fake handler answers with: the loop sends back whatever line it is given. */
const HANDLED = 'handled';

/** @param {number} id @param {Record<string, unknown>} message @param {number} [chat] */
const update = (id, message, chat = MINE) => ({ update_id: id, message: { message_id: id, chat: { id: chat, type: 'private' }, ...message } });

/**
 * A Telegram that holds updates until they are acknowledged: `getUpdates`
 * with an offset drops every update below it, as the real one does.
 *
 * @param {any[]} pending
 */
function fakeTelegram(pending) {
  /** @type {string[]} */
  const calls = [];
  /** @type {{ chatId: number, text: string }[]} */
  const sent = [];
  let queue = [...pending];
  return {
    calls,
    sent,
    pending: () => queue,
    deliver: (/** @type {any} */ next) => { queue.push(next); },
    transport: {
      getUpdates: async (/** @type {{ offset?: number }} */ { offset }) => {
        calls.push('getUpdates:' + (offset ?? 'none'));
        if (offset !== undefined) queue = queue.filter((entry) => entry.update_id >= offset);
        return [...queue];
      },
      sendMessage: async (/** @type {{ chatId: number, text: string }} */ message) => {
        calls.push('send');
        sent.push(message);
      },
    },
  };
}

/** @param {any} telegram @param {Record<string, unknown>} [over] */
function channelOn(telegram, over = {}) {
  return createTelegramChannel({
    transport: telegram.transport, chatId: MINE, pollSeconds: 0, backoff: { minMs: 10, maxMs: 40 },
    handle: async () => HANDLED, sleep: async () => {}, log: () => {}, ...over,
  });
}

describe('the Telegram channel', () => {
  it('handles a text from my chat once, answers it, and acknowledges it only after', async () => {
    const telegram = fakeTelegram([update(7, { text: 'hello' })]);
    /** @type {any[]} */
    const handled = [];
    const channel = channelOn(telegram, {
      handle: async (/** @type {any} */ message) => { telegram.calls.push('handle'); handled.push(message); return HANDLED; },
    });

    await channel.pollOnce();
    await channel.pollOnce();

    expect(handled).toEqual([{ updateId: 7, text: 'hello', replyTo: null, sentAt: null }]);
    expect(telegram.sent).toEqual([{ chatId: MINE, text: HANDLED }]);
    // Asked with no offset, handled, answered, and only then asked from 8 on.
    expect(telegram.calls).toEqual(['getUpdates:none', 'handle', 'send', 'getUpdates:8']);
    expect(telegram.pending()).toEqual([]);
  });

  it('tells the handler which message a text replies to', async () => {
    const telegram = fakeTelegram([update(7, { text: 'done', reply_to_message: { message_id: 55, text: 'not read' } })]);
    /** @type {any[]} */
    const handled = [];
    const channel = channelOn(telegram, { handle: async (/** @type {any} */ message) => { handled.push(message); return HANDLED; } });

    await channel.pollOnce();

    expect(handled).toEqual([{ updateId: 7, text: 'done', replyTo: 55, sentAt: null }]);
  });

  it('handles an update delivered twice once', async () => {
    const twice = update(7, { text: 'hello' });
    let handled = 0;
    const telegram = fakeTelegram([twice]);
    // A Telegram that ignores the acknowledgement and delivers it again.
    telegram.transport.getUpdates = async () => [twice];
    const channel = channelOn(telegram, { handle: async () => { handled += 1; return HANDLED; } });

    await channel.pollOnce();
    await channel.pollOnce();

    expect(handled).toBe(1);
    expect(telegram.sent).toHaveLength(1);
  });

  it('neither loses nor duplicates a message when the process dies between handling and acknowledging', async () => {
    const telegram = fakeTelegram([update(7, { text: 'remember this' })]);
    // What a handler that files does: one record per update id, whoever asks.
    /** @type {Map<number, string>} */
    const filed = new Map();
    const handle = async (/** @type {{ updateId: number, text: string }} */ { updateId, text }) => {
      if (!filed.has(updateId)) filed.set(updateId, text);
      return HANDLED;
    };

    // Handled, then the process dies before the next request acknowledges it.
    await channelOn(telegram, { handle }).pollOnce();
    expect(telegram.pending()).toHaveLength(1);

    // A new process remembers nothing: Telegram delivers the update again.
    const restarted = channelOn(telegram, { handle });
    await restarted.pollOnce();
    await restarted.pollOnce();

    expect([...filed]).toEqual([[7, 'remember this']]);
    expect(telegram.pending()).toEqual([]);
  });

  it('leaves an update unacknowledged when handling it fails, and handles it on the next poll', async () => {
    const telegram = fakeTelegram([update(7, { text: 'first' }), update(8, { text: 'second' })]);
    let attempts = 0;
    /** @type {number[]} */
    const done = [];
    const channel = channelOn(telegram, {
      handle: async (/** @type {{ updateId: number }} */ { updateId }) => {
        attempts += 1;
        if (attempts === 1) throw new Error('the disk is full');
        done.push(updateId);
        return HANDLED;
      },
    });

    await expect(channel.pollOnce()).rejects.toThrow('the disk is full');
    expect(telegram.sent).toEqual([]);
    await channel.pollOnce();

    expect(done).toEqual([7, 8]);
  });

  it('passes over a reply Telegram refuses: the next message is handled and nothing is asked twice', async () => {
    const telegram = fakeTelegram([update(7, { text: 'a question?' }), update(8, { text: 'second' })]);
    telegram.transport.sendMessage = async (/** @type {{ chatId: number, text: string }} */ message) => {
      if (message.text === 'refused') throw new TelegramError('Telegram sendMessage failed (400): Bad Request', 400);
      telegram.sent.push(message);
    };
    /** @type {number[]} */
    const asked = [];
    const channel = channelOn(telegram, {
      handle: async (/** @type {{ updateId: number }} */ { updateId }) => { asked.push(updateId); return updateId === 7 ? 'refused' : HANDLED; },
    });

    await channel.pollOnce();
    await channel.pollOnce();

    expect(asked).toEqual([7, 8]);
    expect(telegram.sent).toEqual([{ chatId: MINE, text: HANDLED }]);
    expect(telegram.pending()).toEqual([]);
  });

  it('sends a reply longer than one message holds as several, in order, none over the limit', async () => {
    const telegram = fakeTelegram([update(7, { text: 'list everything?' })]);
    const long = Array.from({ length: 300 }, (_, index) => '\u2022 statement number ' + index + ' of the answer').join('\n');
    const channel = channelOn(telegram, { handle: async () => long });

    await channel.pollOnce();

    expect(telegram.sent.length).toBeGreaterThan(1);
    expect(telegram.sent.every((message) => message.text.length <= 4096 && message.text.trim() !== '')).toBe(true);
    expect(telegram.sent.map((message) => message.text).join('\n')).toBe(long);
  });

  it('does not work a reply out again when only its send was lost', async () => {
    const telegram = fakeTelegram([update(7, { text: 'a question?' })]);
    let sends = 0;
    telegram.transport.sendMessage = async (/** @type {{ chatId: number, text: string }} */ message) => {
      sends += 1;
      if (sends === 1) throw new TelegramError('Telegram sendMessage could not be reached', null);
      telegram.sent.push(message);
    };
    let asked = 0;
    const channel = channelOn(telegram, { handle: async () => { asked += 1; return HANDLED; } });

    await expect(channel.pollOnce()).rejects.toThrow('could not be reached');
    await channel.pollOnce();
    await channel.pollOnce();

    expect(asked).toBe(1);
    expect(telegram.sent).toEqual([{ chatId: MINE, text: HANDLED }]);
    expect(telegram.pending()).toEqual([]);
  });

  it('gives up on an update that keeps failing, says so once, and goes on to the next', async () => {
    const telegram = fakeTelegram([update(7, { text: 'poison' }), update(8, { text: 'second' })]);
    /** @type {number[]} */
    const tried = [];
    const channel = channelOn(telegram, {
      maxTries: 3,
      handle: async (/** @type {{ updateId: number }} */ { updateId }) => {
        tried.push(updateId);
        if (updateId === 7) throw new Error('always');
        return HANDLED;
      },
    });

    await expect(channel.pollOnce()).rejects.toThrow('always');
    await expect(channel.pollOnce()).rejects.toThrow('always');
    await channel.pollOnce();
    await channel.pollOnce();

    expect(tried).toEqual([7, 7, 7, 8]);
    expect(telegram.sent).toEqual([{ chatId: MINE, text: TELEGRAM_TEXTS.passedOver }, { chatId: MINE, text: HANDLED }]);
    expect(telegram.pending()).toEqual([]);
  });

  it('never gives up on an update while Telegram cannot be reached', async () => {
    const telegram = fakeTelegram([update(7, { text: 'hello' })]);
    let down = true;
    telegram.transport.sendMessage = async (/** @type {{ chatId: number, text: string }} */ message) => {
      if (down) throw new TelegramError('Telegram sendMessage could not be reached', null);
      telegram.sent.push(message);
    };
    const channel = channelOn(telegram, { maxTries: 2 });

    for (let attempt = 0; attempt < 5; attempt += 1) await expect(channel.pollOnce()).rejects.toThrow('could not be reached');
    down = false;
    await channel.pollOnce();

    expect(telegram.sent).toEqual([{ chatId: MINE, text: HANDLED }]);
  });

  it('drops an update from another chat: nothing sent, nothing handled, nothing said of it, and it is not asked for again', async () => {
    const telegram = fakeTelegram([update(7, { text: 'who is this', from: { first_name: 'Someone' } }, OTHER)]);
    let handled = 0;
    /** @type {unknown[]} */
    const logged = [];
    const channel = channelOn(telegram, {
      handle: async () => { handled += 1; return HANDLED; },
      log: (/** @type {unknown[]} */ ...args) => { logged.push(...args); },
    });

    await channel.pollOnce();
    await channel.pollOnce();

    expect(handled).toBe(0);
    expect(telegram.sent).toEqual([]);
    expect(JSON.stringify(logged)).not.toMatch(/who is this|Someone|2002/);
    expect(telegram.calls).toEqual(['getUpdates:none', 'getUpdates:8']);
  });

  it('drops an update that is not a message, and one with no chat', async () => {
    const telegram = fakeTelegram([{ update_id: 7, edited_message: { chat: { id: MINE }, text: 'edited' } }, { update_id: 8, message: { text: 'no chat' } }]);
    let handled = 0;
    const channel = channelOn(telegram, { handle: async () => { handled += 1; return HANDLED; } });

    await channel.pollOnce();

    expect(handled).toBe(0);
    expect(telegram.sent).toEqual([]);
  });

  it('answers a voice note, a photo and a file with the line that points to the Shortcut, and hands none to the handler', async () => {
    const telegram = fakeTelegram([
      update(7, { voice: { file_id: 'v', duration: 3 } }),
      update(8, { photo: [{ file_id: 'p' }], caption: 'a caption is not a sentence said to the bot' }),
      update(9, { document: { file_id: 'd', file_name: 'statement.pdf' } }),
    ]);
    let handled = 0;
    const channel = channelOn(telegram, { handle: async () => { handled += 1; return HANDLED; } });

    await channel.pollOnce();

    expect(handled).toBe(0);
    expect(telegram.sent).toEqual([7, 8, 9].map(() => ({ chatId: MINE, text: TELEGRAM_TEXTS.notText })));
    expect(TELEGRAM_TEXTS.notText).toMatch(/Shortcut/);
  });

  it('backs off and retries when the connection is lost, without ending the loop, and starts over once it is back', async () => {
    const telegram = fakeTelegram([]);
    /** @type {number[]} */
    const slept = [];
    let polls = 0;
    /** @type {{ stop: () => void, run: () => Promise<void> }} */
    let channel;
    telegram.transport.getUpdates = async () => {
      polls += 1;
      // Down for four polls, back for one, down again, then the test ends it.
      if (polls <= 4 || polls === 6) throw new Error('fetch failed');
      if (polls === 7) channel.stop();
      return [];
    };
    channel = channelOn(telegram, { sleep: async (/** @type {number} */ ms) => { slept.push(ms); } });

    await channel.run();

    // 10, doubled to the cap of 40; then from 10 again after a good poll.
    expect(slept).toEqual([10, 20, 40, 40, 10]);
    expect(polls).toBe(7);
  });
});

describe('when a message was sent', () => {
  it('is handed on as the instant Telegram dated it, and as unknown when the date is missing or ahead', async () => {
    const ahead = Math.floor(Date.now() / 1000) + 86400;
    const telegram = fakeTelegram([
      update(30, { text: 'last night', date: 1790199000 }),
      update(31, { voice: { file_id: 'v31' }, date: 1790199060 }),
      update(32, { text: 'tomorrow', date: ahead }),
      update(33, { text: 'odd', date: 'yesterday' }),
    ]);
    /** @type {any[]} */
    const seen = [];
    const channel = channelOn(telegram, {
      handle: async (/** @type {any} */ message) => { seen.push(message.sentAt); return HANDLED; },
      handleVoice: async (/** @type {any} */ voice) => { seen.push(voice.sentAt); return HANDLED; },
    });
    await channel.pollOnce();
    expect(seen).toEqual(['2026-09-23T21:30:00.000Z', '2026-09-23T21:31:00.000Z', null, null]);
  });
});

describe('a voice note on the channel (ADR 0094)', () => {
  it('goes to the voice handler with its file id, media type and what it replies to', async () => {
    const telegram = fakeTelegram([update(20, { voice: { file_id: 'v20', mime_type: 'audio/ogg', duration: 4 }, reply_to_message: { message_id: 5 } })]);
    /** @type {any[]} */
    const seen = [];
    const channel = channelOn(telegram, {
      handleVoice: async (/** @type {any} */ voice) => {
        seen.push(voice);
        return 'heard';
      },
    });
    await channel.pollOnce();
    expect(seen).toEqual([{ updateId: 20, fileId: 'v20', mediaType: 'audio/ogg', replyTo: 5, sentAt: null }]);
    expect(telegram.sent).toEqual([{ chatId: MINE, text: 'heard' }]);
  });
});

describe('a tap on a button (ADR 0103)', () => {
  /** @param {number} [chat] */
  const tap = (chat = MINE) => ({ update_id: 9, callback_query: { id: 'q1', data: 'ci:x', message: { message_id: 55, chat: { id: chat } } } });

  /** @param {any[]} pending @param {(call: string) => void} [on] */
  function tapped(pending, on = () => {}) {
    const telegram = fakeTelegram(pending);
    /** @type {any[]} */
    const shown = [];
    /** @type {string[]} what was tapped, and the message it was under */
    const data = [];
    Object.assign(telegram.transport, {
      editMessage: async (/** @type {any} */ message) => { on('edit'); shown.push(message); },
      answerTap: async (/** @type {string} */ id, /** @type {string | null} */ notice) => { on('answer'); shown.push([id, notice]); },
    });
    const channel = channelOn(telegram, { handleTap: async (/** @type {string} */ given, /** @type {number | null} */ under) => { data.push(given + ' under ' + under); return { text: 'next', keyboard: [], notice: null }; } });
    return { telegram, channel, shown, data };
  }

  it('is handled, shown in the same message and answered, with no new message', async () => {
    const { telegram, channel, shown, data } = tapped([tap()]);
    await channel.pollOnce();
    expect(data).toEqual(['ci:x under 55']);
    expect(shown).toEqual([{ chatId: MINE, messageId: 55, text: 'next', keyboard: [] }, ['q1', null]]);
    expect(telegram.sent).toEqual([]);
  });

  it('from another chat is dropped unread', async () => {
    const { channel, shown, data } = tapped([tap(OTHER)]);
    await channel.pollOnce();
    expect([shown, data]).toEqual([[], []]);
  });

  it('Telegram refuses to show does not hold up the loop; one it never answered comes back', async () => {
    const refused = tapped([tap()], () => { throw new TelegramError('query is too old', 400); });
    await refused.channel.pollOnce();
    await refused.channel.pollOnce();
    expect(refused.telegram.pending()).toEqual([]);

    const lost = tapped([tap()], () => { throw new TelegramError('could not be reached', null); });
    await expect(lost.channel.pollOnce()).rejects.toThrow('could not be reached');
    expect(lost.telegram.pending()).toHaveLength(1);
  });
});

describe('the check-in form (ADR 0111)', () => {
  const FORM = 'https://example.org/#ci.x';
  const sentBack = update(7, { web_app_data: { data: '{"v":1}', button_text: 'Check-in' } });

  it('hands what the form sent to its own handler, and answers with a fresh button', async () => {
    const telegram = fakeTelegram([sentBack]);
    /** @type {any[]} */
    const forms = [];
    await channelOn(telegram, { handleForm: async (/** @type {any} */ form) => { forms.push(form); return { text: 'saved', formUrl: FORM }; } }).pollOnce();
    expect(forms).toEqual([{ updateId: 7, data: '{"v":1}' }]);
    expect(telegram.sent).toEqual([{ chatId: MINE, text: 'saved', formUrl: FORM }]);
  });

  it('reads no form from another chat', async () => {
    const telegram = fakeTelegram([update(7, { web_app_data: { data: 'x' } }, OTHER)]);
    await channelOn(telegram, { handleForm: async () => { throw new Error('read'); } }).pollOnce();
    expect(telegram.sent).toEqual([]);
  });

  it('still answers when Telegram refuses the button, without filing again', async () => {
    const telegram = fakeTelegram([sentBack]);
    const send = telegram.transport.sendMessage;
    telegram.transport.sendMessage = async (/** @type {any} */ message) => {
      if (message.formUrl !== undefined) throw new TelegramError('refused', 400);
      return send(message);
    };
    let handled = 0;
    await channelOn(telegram, { handleForm: async () => { handled += 1; return { text: 'saved', formUrl: FORM }; } }).pollOnce();
    expect(handled).toBe(1);
    expect(telegram.sent).toEqual([{ chatId: MINE, text: 'saved' }]);
  });
});
