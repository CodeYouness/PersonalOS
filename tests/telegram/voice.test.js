/**
 * A voice note sent to the chat (ADR 0094): downloaded, kept and
 * transcribed (ADR 0093), then filed as a capture, or as the day's open
 * answer when it replies to the evening reminder. Telegram and whisper are
 * stand-ins; no model is configured, so the rules file a capture.
 */

import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { TelegramError } from '@/lib/telegram/transport.js';

const REMINDER_DAY = '2026-09-24';
const SAME_EVENING = new Date('2026-09-24T20:00:00Z');
const REMINDER_MESSAGE = 4242;

/** @type {string} */
let sandbox;
/** @type {typeof import('@/lib/store.js')} */
let store;
/** @type {typeof import('@/lib/telegram/texts.js')} */
let texts;
/** @type {typeof import('@/lib/telegram/voice.js').makeTelegramVoiceHandler} */
let makeHandler;

beforeAll(async () => {
  sandbox = await mkdtemp(path.join(tmpdir(), 'personalos-telegram-voice-'));
  await cp('data/seed.json', path.join(sandbox, 'seed.json'));
  process.env.DATA_DIR = sandbox;
  delete process.env.ANTHROPIC_API_KEY;
  store = await import('@/lib/store.js');
  texts = await import('@/lib/telegram/texts.js');
  ({ makeTelegramVoiceHandler: makeHandler } = await import('@/lib/telegram/voice.js'));
});

afterAll(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

beforeEach(async () => {
  await store.resetToSeed();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(SAME_EVENING);
  await store.recordRun({
    schedule: 'evening-reminder', startedBy: 'schedule', engine: 'script', startedAt: '2026-09-24T19:30:00.000Z',
    durationMs: 300, outcome: 'ok', about: REMINDER_DAY, messageId: REMINDER_MESSAGE,
  });
});

afterEach(() => {
  vi.useRealTimers();
});

/**
 * @param {string} heard what the stand-in whisper hears
 * @param {{ fail?: unknown }} [options]
 */
function handlerHearing(heard, { fail } = {}) {
  const download = vi.fn(async () => {
    if (fail !== undefined) throw fail;
    return new Uint8Array([1, 2, 3]);
  });
  const transcribe = vi.fn(async () => (heard === 'FAIL' ? { ok: /** @type {const} */ (false), reason: /** @type {const} */ ('failed'), error: 'model not loaded' } : { ok: /** @type {const} */ (true), text: heard }));
  return { download, transcribe, handle: makeHandler({ download, voice: { transcribe } }) };
}

const voice = (/** @type {number} */ updateId, replyTo = /** @type {number | null} */ (null)) => ({ updateId, fileId: 'file-' + updateId, mediaType: 'audio/ogg', replyTo });

describe('a voice note from Telegram', () => {
  it('is kept, transcribed and filed as a capture, and the reply says what was heard and where it went', async () => {
    const { handle, download } = handlerHearing('chiamare l\'idraulico domani');
    const reply = await handle(voice(10));
    expect(reply).toBe(texts.heardReply('chiamare l\'idraulico domani') + '\n' + texts.captureReply('task', 'rules'));
    expect(download).toHaveBeenCalledWith('file-10', expect.any(Number));
    const [note] = await store.getVoiceNotes();
    expect(note).toMatchObject({ origin: 'telegram', clientId: 'telegram:10', mediaType: 'audio/ogg' });
    expect(note.filedAt).not.toBeNull();
    expect(await store.findCaptureByClientId('telegram', 'telegram:10')).toMatchObject({ text: 'chiamare l\'idraulico domani' });
  });

  it('is said when it was sent: the note and its capture carry Telegram\'s time', async () => {
    const sentAt = '2026-01-05T08:00:00.000Z';
    const { handle } = handlerHearing('comprare il latte');
    await handle({ ...voice(14), sentAt });
    expect((await store.getVoiceNotes())[0].saidAt).toBe(sentAt);
    expect((await store.findCaptureByClientId('telegram', 'telegram:14'))?.saidAt).toBe(sentAt);
  });

  it('is filed once when Telegram delivers it again, with no second download', async () => {
    const { handle, download, transcribe } = handlerHearing('comprare il pane');
    const first = await handle(voice(11));
    const again = await handle(voice(11));
    expect(again).toBe(first);
    expect(download).toHaveBeenCalledTimes(1);
    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(await store.getVoiceNotes()).toHaveLength(1);
  });

  it('is kept when it cannot be transcribed, and a redelivery files it without downloading again', async () => {
    const failing = handlerHearing('FAIL');
    expect(await failing.handle(voice(12))).toBe(texts.TELEGRAM_TEXTS.voiceKept);
    expect((await store.getVoiceNotes())[0]).toMatchObject({ filedAt: null });

    const working = handlerHearing('pagare l\'affitto');
    const reply = await working.handle(voice(12));
    expect(reply).toContain(texts.heardReply('pagare l\'affitto'));
    expect(working.download).not.toHaveBeenCalled();
    expect((await store.getVoiceNotes())[0].filedAt).not.toBeNull();
  });

  it('says a note with nothing in it was heard empty, and files nothing', async () => {
    const captures = (await store.getCaptures()).length;
    expect(await handlerHearing('').handle(voice(13))).toBe(texts.TELEGRAM_TEXTS.voiceEmpty);
    expect((await store.getCaptures()).length).toBe(captures);
  });

  it('a reply to the evening reminder is that day\'s open answer, linked to the note', async () => {
    const { handle } = handlerHearing('giornata lunga, ho camminato');
    const reply = await handle(voice(14, REMINDER_MESSAGE));
    expect(reply).toBe(texts.heardReply('giornata lunga, ho camminato') + '\n' + texts.TELEGRAM_TEXTS.replyFiled);
    const entries = await store.getJournalEntries(REMINDER_DAY, REMINDER_DAY);
    expect(entries.map((entry) => entry.text)).toEqual(['giornata lunga, ho camminato']);
    const [note] = await store.getVoiceNotes();
    expect(note.filedAt).not.toBeNull();
    const links = await store.getLinks({ from: entries[0].id });
    expect(links.some((link) => link.to === note.id && link.rel === 'derived_from')).toBe(true);
    expect(await handle(voice(14, REMINDER_MESSAGE))).toBe(texts.TELEGRAM_TEXTS.replyFiled);
  });

  it('says a note too large, or refused by Telegram, is not taken; a lost connection is thrown to be tried again', async () => {
    expect(await handlerHearing('x', { fail: new TelegramError('too big', 413) }).handle(voice(15))).toBe(texts.TELEGRAM_TEXTS.voiceTooLarge);
    expect(await handlerHearing('x', { fail: new TelegramError('bad file', 400) }).handle(voice(16))).toBe(texts.TELEGRAM_TEXTS.voiceNotTaken);
    await expect(handlerHearing('x', { fail: new TelegramError('could not be reached', null) }).handle(voice(17))).rejects.toThrow();
    expect(await store.getVoiceNotes()).toEqual([]);
  });
});
