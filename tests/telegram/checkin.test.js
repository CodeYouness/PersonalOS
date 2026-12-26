/**
 * The check-in answered by tapping in the chat (ADR 0103), on the seed in a
 * throwaway DATA_DIR with the clock pinned. Every tap here is the data of a
 * button the message really showed.
 */

import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const DAY = '2026-09-24';

/** @type {string} */
let sandbox;
/** @type {typeof import('@/lib/store.js')} */
let store;
/** @type {typeof import('@/lib/telegram/checkin.js')} */
let checkin;
/** @type {typeof import('@/lib/checkin/day.js')} */
let day;

beforeAll(async () => {
  sandbox = await mkdtemp(path.join(tmpdir(), 'personalos-telegram-checkin-'));
  await cp('data/seed.json', path.join(sandbox, 'seed.json'));
  process.env.DATA_DIR = sandbox;
  store = await import('@/lib/store.js');
  checkin = await import('@/lib/telegram/checkin.js');
  day = await import('@/lib/checkin/day.js');
});

afterAll(() => rm(sandbox, { recursive: true, force: true }));

beforeEach(async () => {
  await store.resetToSeed();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-09-24T20:00:00Z'));
});

afterEach(() => { vi.useRealTimers(); });

/** @param {{ keyboard: import('@/lib/telegram/transport.js').Keyboard }} view @param {string} label */
function button(view, label) {
  const found = view.keyboard.flat().find((entry) => entry.text === label);
  if (found === undefined) throw new Error('no button ' + label + ' among ' + view.keyboard.flat().map((entry) => entry.text).join(', '));
  return found.data;
}

/** Taps a run of buttons, each on the message the one before left. @param {string[]} labels */
async function walk(...labels) {
  /** @type {any} */
  let view = { keyboard: checkin.reminderKeyboard(DAY) };
  for (const label of labels) {
    view = await checkin.handleCheckinTap(button(view, label));
    for (const entry of view.keyboard.flat()) expect(Buffer.byteLength(entry.data), entry.text).toBeLessThanOrEqual(64);
  }
  return view;
}

const records = async () => (await store.getActionRecords({ day: DAY })).length;

describe('the check-in in the chat', () => {
  it('fills the day from the first tap to the last, as Home reads it', async () => {
    const view = await walk('Inizia', 'Read', 'Glasses of water (8)', "Nient'altro", 'Per scelta', '4', '3', 'Allenamento', '1h 30m', 'Avanti');

    expect(view.text).toContain('Check-in completo.');
    expect(await day.questionsFor(DAY)).toMatchObject({ done: true });
    const log = await store.getDailyLog(DAY);
    expect(log).toMatchObject({ mood: 4, energy: 3, time: { training: 90 }, habits: { habit_read: true, habit_water: 8 }, skips: { habit_move: 'on-purpose', habit_deep_work: 'on-purpose' } });
  });

  it('keeps what was tapped when you stop, and says what is left', async () => {
    const view = await walk('Inizia', 'Read', "Nient'altro", 'Avanti', '4', 'Avanti', 'Avanti');
    expect(view.text).toContain('Restano: abitudini, tempo.');
    expect((await store.getDailyLog(DAY)).mood).toBe(4);
    expect((await walk('Inizia')).keyboard.flat().map((/** @type {any} */ entry) => entry.text)).not.toContain('Read');
  });

  it('files a tap delivered twice once, and never lowers a count past its target', async () => {
    const start = await walk('Inizia');
    const water = button(start, 'Glasses of water (8)');
    await checkin.handleCheckinTap(water);
    const after = await records();
    await checkin.handleCheckinTap(water);
    expect(await records()).toBe(after);

    await store.logHabitValue({ date: DAY, habitId: 'habit_water', value: 11 });
    await checkin.handleCheckinTap(water);
    expect((await store.getDailyLog(DAY)).habits.habit_water).toBe(11);

    for (const data of ['ci:20260924:m:4', 'ci:20260924:t:work:60', 'ci:20260924:r:forgotten', 'ci:20260924:n']) {
      await checkin.handleCheckinTap(data);
      const once = await records();
      await checkin.handleCheckinTap(data);
      expect(await records(), data).toBe(once);
    }
  });

  it('answers the day of the message, tapped the day after', async () => {
    const start = await walk('Inizia');
    vi.setSystemTime(new Date('2026-09-25T06:00:00Z'));
    await checkin.handleCheckinTap(button(start, 'Read'));
    expect((await store.getDailyLog(DAY)).habits.habit_read).toBe(true);
    expect((await store.getDailyLog('2026-09-25')).habits.habit_read).toBeUndefined();
  });

  it('takes the last answer back, and once', async () => {
    const view = await walk('Inizia', 'Read');
    const undo = button(view, 'Annulla ultimo');
    expect(await checkin.handleCheckinTap(undo)).toMatchObject({ notice: 'Annullato.' });
    expect((await store.getDailyLog(DAY)).habits.habit_read).not.toBe(true);
    const back = await checkin.handleCheckinTap(undo);
    expect(back.keyboard.flat().map((entry) => entry.text)).toContain('Read');
  });

  it('can take back time already declared, and change it', async () => {
    const view = await walk('Inizia', "Nient'altro", 'Avanti', 'Avanti', 'Avanti', 'Lavoro', '8h', 'Lavoro 8h', '6h');
    expect((await store.getDailyLog(DAY)).time).toEqual({ work: 360 });
    await checkin.handleCheckinTap(button(view, 'Annulla ultimo'));
    expect((await store.getDailyLog(DAY)).time).toEqual({ work: 480 });
  });

  it('puts it off with nothing written, and can be taken up again', async () => {
    const view = await walk('Stasera no');
    expect(view.text).toBe('Va bene, a domani.');
    expect(await records()).toBe(0);
    expect((await checkin.handleCheckinTap(button(view, 'Riprendi'))).keyboard.flat().length).toBeGreaterThan(1);
  });

  it('asks of a past appointment only whether there is nothing to note', async () => {
    await store.createAppointment({ title: 'Dentist', date: DAY, startTime: '09:00' });
    const view = await walk('Inizia', "Nient'altro", 'Avanti');
    expect(view.text).toContain('09:00 Dentist');
    await checkin.handleCheckinTap(button(view, 'Niente da annotare'));
    expect((await day.questionsFor(DAY)).questions.find((question) => question.kind === 'appointment')?.answered).toBe(true);
  });

  it('files nothing from a button it did not write', async () => {
    const other = await store.createTask({ text: 'x' }).catch(() => null);
    for (const data of ['', 'ci', 'ci:20260924', 'ci:20260924:m:9', 'ci:20260924:m:', 'ci:20260924:t:work:7', 'ci:20260924:t:work', 'ci:20260924:r:lazy', 'ci:20260924:go:nowhere', 'ci:20260925:m:4', 'ci:20261399:m:4', 'ci:20260924:u:' + (other?.id ?? 'action_none')]) {
      expect(await checkin.handleCheckinTap(data), data).toMatchObject({ text: null, notice: 'Questo bottone non vale più.' });
    }
    expect(await records()).toBe(0);
  });
});

describe('a tap on a reminder whose send heard no answer (ADR 0105)', () => {
  const reminders = () => store.getRuns({ schedule: 'evening-reminder' });

  it('records the message as that day\'s reminder, once', async () => {
    const [[start]] = checkin.reminderKeyboard(DAY);
    await checkin.handleCheckinTap(start.data, 77);
    await checkin.handleCheckinTap(start.data, 77);
    const runs = await reminders();
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ startedBy: 'telegram', outcome: 'ok', about: DAY, messageId: 77 });
  });

  it('records nothing for an earlier evening, or for a button it does not know', async () => {
    const [[start]] = checkin.reminderKeyboard('2026-09-23');
    await checkin.handleCheckinTap(start.data, 76);
    await checkin.handleCheckinTap('ci:nonsense', 77);
    expect(await reminders()).toEqual([]);
  });
});
