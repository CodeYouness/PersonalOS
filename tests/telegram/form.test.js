/**
 * The check-in form (ADR 0111), from the address the bot writes to the day as
 * filed: what the page reads is what lib/telegram/form-link.js wrote, and what
 * is filed is what the page's own code sent. On the seed, in a throwaway
 * DATA_DIR, with the clock pinned.
 */

import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { daysAt, fits, messageOf, questionsOn, readPayload } from '@/telegram-form/answers.js';

vi.mock('@/lib/checkin/interpret.js', () => ({ readOpenAnswer: vi.fn(async () => ({ outcome: 'nothing' })) }));

const DAY = '2026-09-24';
const BASE = 'https://example.org/form';

/** @type {string} */
let sandbox;
/** @type {typeof import('@/lib/store.js')} */
let store;
/** @type {typeof import('@/lib/telegram/form.js')} */
let form;
/** @type {typeof import('@/lib/telegram/form-link.js')} */
let link;
/** @type {typeof import('@/lib/checkin/day.js')} */
let checkin;

beforeAll(async () => {
  sandbox = await mkdtemp(path.join(tmpdir(), 'personalos-telegram-form-'));
  await cp('data/seed.json', path.join(sandbox, 'seed.json'));
  process.env.DATA_DIR = sandbox;
  process.env.TELEGRAM_FORM_URL = BASE + '/';
  store = await import('@/lib/store.js');
  form = await import('@/lib/telegram/form.js');
  link = await import('@/lib/telegram/form-link.js');
  checkin = await import('@/lib/checkin/day.js');
});

afterAll(async () => {
  delete process.env.TELEGRAM_FORM_URL;
  await rm(sandbox, { recursive: true, force: true });
});

beforeEach(async () => {
  await store.resetToSeed();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-09-24T20:00:00Z'));
});

afterEach(() => { vi.useRealTimers(); });

async function opened() {
  const url = /** @type {string} */ (await link.checkinFormUrl());
  const payload = readPayload(new URL(url).hash);
  if (payload === null) throw new Error('the page could not read ' + url);
  return { url, payload };
}

/** @param {Partial<import('@/telegram-form/answers.js').Filled>} over */
const filled = (over) => /** @type {string} */ (messageOf({ day: DAY, done: [], left: [], reason: null, appointments: {}, mood: null, energy: null, time: {}, noTime: false, note: '', ...over }));

describe('the form\'s address', () => {
  it('keeps everything it asks after the #, which no host is sent', async () => {
    const { url, payload } = await opened();
    expect(new URL(url).search).toBe('');
    expect(url.split('#')[0]).toBe(BASE + '/');
    expect(payload.h.map(([, label]) => label)).toContain('Read');
    expect(payload.z).toBe('Europe/Rome');
  });

  it('is read whatever Telegram adds after it', async () => {
    const hash = new URL((await opened()).url).hash;
    for (const added of ['&tgWebAppVersion=9.6', '?tgWebAppData=x%3Dy&tgWebAppVersion=9.6']) expect(readPayload(hash + added)).toEqual(readPayload(hash));
    for (const bad of ['', '#tgWebAppVersion=9.6', '#ci.e30', '#ci.!!']) expect(readPayload(bad)).toBeNull();
  });

  it('leaves out the appointments furthest ahead rather than grow past its bound', () => {
    const appointments = /** @type {any} */ (Array.from({ length: 60 }, (_, index) => ({ id: 'appointment_' + index, title: 'Riunione ' + index, date: DAY, startTime: '10:' + String(index).padStart(2, '0') })));
    const url = link.formUrlFor({ base: BASE, habits: [], appointments, day: DAY, timezone: 'Europe/Rome', maxChars: 1500 });
    const kept = readPayload(new URL(url).hash)?.a ?? [];
    expect(url.length).toBeLessThanOrEqual(1500);
    expect(kept.length).toBeGreaterThan(0);
    expect(kept[0][3]).toBe('Riunione 0');
  });
});

describe('what the page asks', () => {
  it('opens on the day just ended until five in the morning, in the user\'s zone', () => {
    expect(daysAt('Europe/Rome', new Date('2026-09-24T22:30:00Z'))).toMatchObject({ today: '2026-09-25', yesterday: DAY, opensOn: DAY, time: '00:30' });
    expect(daysAt('Europe/Rome', new Date('2026-09-24T20:00:00Z'))).toMatchObject({ today: DAY, opensOn: DAY });
    expect(daysAt('Europe/Rome', new Date('2026-12-31T23:30:00Z'))).toMatchObject({ today: '2027-01-01', yesterday: '2026-12-31' });
  });

  it('asks a habit on its weekdays and an appointment once it has started', () => {
    /** @type {any} */
    const payload = { h: [['a', 'Giovedì', '4', null], ['b', 'Domenica', '7', null]], a: [['x', DAY, '09:00', 'Prima'], ['y', DAY, '23:00', 'Dopo']] };
    const now = { today: DAY, time: '22:00' };
    expect(questionsOn(payload, DAY, now)).toEqual({ habits: [payload.h[0]], appointments: [payload.a[0]] });
    expect(questionsOn(payload, '2026-09-27', { today: '2026-09-28', time: '08:00' }).habits).toEqual([payload.h[1]]);
    expect(questionsOn(payload, DAY, { today: '2026-09-25', time: '08:00' }).appointments).toHaveLength(2);
  });

  it('sends nothing when nothing was answered, and knows what is too long', () => {
    expect(filled({ left: ['a'], time: { work: 0 } })).toBeNull();
    expect(fits(filled({ note: 'è'.repeat(2000) }))).toBe(true);
    expect(fits(filled({ note: 'è'.repeat(2100) }))).toBe(false);
  });
});

describe('a form sent back', () => {
  /** Every question of the day, answered from what the page shows. */
  async function whole() {
    const { payload } = await opened();
    const { habits, appointments } = questionsOn(payload, DAY, daysAt(payload.z));
    const done = habits.filter(([, label]) => ['Read', 'Glasses of water'].includes(label)).map(([key]) => key);
    return filled({
      done, left: habits.map(([key]) => key).filter((key) => !done.includes(key)), reason: 'on-purpose',
      appointments: Object.fromEntries(appointments.map(([key]) => [key, null])), mood: 4, energy: 3, time: { training: 90 }, note: 'Una bella giornata.',
    });
  }

  it('fills the whole day at once', async () => {
    const reply = await form.handleCheckinForm({ updateId: 7, data: await whole() });

    expect(reply.text).toBe('Check-in completo. Giorno: 24/09.');
    expect(reply.formUrl).toContain(BASE);
    expect(await checkin.questionsFor(DAY)).toMatchObject({ done: true });
    expect(await store.getDailyLog(DAY)).toMatchObject({ mood: 4, energy: 3, time: { training: 90 }, habits: { habit_read: true, habit_water: 8 }, skips: { habit_move: 'on-purpose' } });
    expect(await store.findJournalEntryByClientId('telegram:7')).toMatchObject({ text: 'Una bella giornata.' });
  });

  it('is filed once when delivered twice', async () => {
    const data = await whole();
    await form.handleCheckinForm({ updateId: 7, data });
    const before = (await store.getActionRecords({ day: DAY })).length;
    await form.handleCheckinForm({ updateId: 7, data });
    expect((await store.getActionRecords({ day: DAY })).length).toBe(before);
  });

  it('read the morning after is still for the evening it was filled in', async () => {
    const data = await whole();
    vi.setSystemTime(new Date('2026-09-25T06:00:00Z'));
    const { text } = await form.handleCheckinForm({ updateId: 8, data });
    expect(text).toContain('24/09');
    expect(await store.getDailyLog(DAY)).toMatchObject({ mood: 4 });
    expect((await store.getDailyLog('2026-09-25')).mood).toBeNull();
  });

  it('says what is left, and never takes back what the app already holds', async () => {
    const { payload } = await opened();
    const read = /** @type {any} */ (payload.h.find(([, label]) => label === 'Read'))[0];
    await checkin.answerCheckin(DAY, [{ questionId: 'habit:habit_read', value: { done: true } }]);
    const { text } = await form.handleCheckinForm({ updateId: 9, data: filled({ left: [read], reason: 'forgotten', mood: 2 }) });
    expect(text).toMatch(/^Salvato\. Restano: abitudini/);
    const log = await store.getDailyLog(DAY);
    expect(log.habits.habit_read).toBe(true);
    expect(log.skips?.habit_read).toBeUndefined();
  });

  it.each([
    ['not JSON', 'ciao'], ['null', 'null'], ['another version', '{"v":2,"d":"2026-09-24","m":3}'],
    ['a day to come', '{"v":1,"d":"2026-09-25","m":3}'], ['a day too old', '{"v":1,"d":"2026-01-01","m":3}'], ['no day', '{"v":1,"m":3}'],
  ])('files nothing of %s, and says so', async (_what, data) => {
    expect((await form.handleCheckinForm({ updateId: 1, data })).text).toContain('Non sono riuscito a leggere');
    expect(await store.getActionRecords({ day: DAY })).toEqual([]);
  });

  it('drops the values it does not know', async () => {
    const data = JSON.stringify({ v: 1, d: DAY, h: 'x', u: [1], r: 'boh', a: ['x', [1, 2]], m: 9, e: '3', t: { work: 7, moon: 30 }, o: 5 });
    await form.handleCheckinForm({ updateId: 1, data });
    expect(await store.getActionRecords({ day: DAY })).toEqual([]);
  });
});

describe('/checkin', () => {
  it('brings the button and files nothing', async () => {
    const { handleTelegramText } = await import('@/lib/telegram/handle.js');
    for (const text of ['/checkin', '/CheckIn@my_bot ']) {
      expect(await handleTelegramText({ updateId: 3, text, replyTo: null })).toMatchObject({ text: 'Ecco il pulsante Check-in, qui sotto.', formUrl: expect.stringContaining(BASE) });
    }
  });
});
