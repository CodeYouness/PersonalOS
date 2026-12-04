/**
 * A past appointment as a check-in question (ADR 0037): an appointment of
 * the day that has started is asked "How did it go?", answered by a line
 * kept in the journal about it or by "nothing to note", and asked again once
 * that answer is undone. Run against the seed in a throwaway DATA_DIR with
 * the clock pinned; no model is reached.
 */

import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/** Thursday 24 September 2026, noon in Rome. */
const NOON = new Date('2026-09-24T10:00:00Z');
const DAY = '2026-09-24';
const YESTERDAY = '2026-09-23';

/** @type {string} */
let sandbox;
/** @type {typeof import('@/lib/checkin/day.js')} */
let checkin;
/** @type {typeof import('@/lib/actions/registry.js')} */
let registry;
/** @type {typeof import('@/lib/store.js')} */
let store;

beforeAll(async () => {
  sandbox = await mkdtemp(path.join(tmpdir(), 'personalos-checkin-appointment-'));
  await cp('data/seed.json', path.join(sandbox, 'seed.json'));
  process.env.DATA_DIR = sandbox;
  checkin = await import('@/lib/checkin/day.js');
  registry = await import('@/lib/actions/registry.js');
  store = await import('@/lib/store.js');
});

afterAll(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

beforeEach(async () => {
  await store.resetToSeed();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOON);
});

afterEach(() => {
  vi.useRealTimers();
});

/**
 * @param {string} title
 * @param {string} date
 * @param {string} startTime
 */
function appointment(title, date, startTime) {
  return store.createAppointment({ title, date, startTime, source: 'user' });
}

/** @param {string} day */
async function appointmentQuestions(day) {
  const { questions } = await checkin.questionsFor(day);
  return questions.filter((question) => question.kind === 'appointment');
}

describe('a past appointment in the check-in', () => {
  it('asks today the ones that have started, in the order of their start, after the habits and before mood', async () => {
    const dentist = await appointment('Dentist', DAY, '11:30');
    const call = await appointment('Call with Marco', DAY, '09:00');
    await appointment('Dinner', DAY, '20:00');

    const { questions } = await checkin.questionsFor(DAY);
    const asked = questions.filter((question) => question.kind === 'appointment');
    expect(asked.map((question) => question.id)).toEqual(['appointment:' + call.id, 'appointment:' + dentist.id]);
    expect(asked[0]).toMatchObject({ label: 'Call with Marco', startTime: '09:00', answered: false });
    const kinds = questions.map((question) => question.kind);
    expect(kinds.lastIndexOf('habit')).toBeLessThan(kinds.indexOf('appointment'));
    expect(kinds.lastIndexOf('appointment')).toBeLessThan(kinds.indexOf('mood'));
  });

  it('asks every one of a day gone by, and none of a day ahead', async () => {
    await appointment('Late meeting', YESTERDAY, '22:00');
    await appointment('Tomorrow', '2026-09-25', '08:00');
    expect((await appointmentQuestions(YESTERDAY)).map((question) => question.label)).toEqual(['Late meeting']);
    expect(await appointmentQuestions('2026-09-25')).toEqual([]);
  });

  it('keeps a line on how it went in the journal, about the appointment, and closes the question', async () => {
    const dentist = await appointment('Dentist', DAY, '09:00');
    const { lines } = await checkin.answerCheckin(DAY, [{ questionId: 'appointment:' + dentist.id, value: { text: 'Tutto bene, niente carie' } }]);

    expect(lines).toEqual([expect.objectContaining({ name: 'journal.add', status: 'done', text: 'Noted how Dentist went', undoable: true })]);
    const entries = await store.getJournalEntries(DAY, DAY);
    expect(entries.map((entry) => entry.text)).toEqual(['Tutto bene, niente carie']);
    const links = await store.getLinks({ from: entries[0].id, rel: 'about' });
    expect(links.map((link) => link.to)).toEqual([dentist.id]);
    expect(await appointmentQuestions(DAY)).toEqual([expect.objectContaining({ answered: true })]);
  });

  it('closes the question with nothing to note, and asks it again once that is undone', async () => {
    const call = await appointment('Call', DAY, '09:00');
    const { lines } = await checkin.answerCheckin(DAY, [{ questionId: 'appointment:' + call.id, value: { none: true } }]);
    expect(lines).toEqual([expect.objectContaining({ name: 'appointment.none', status: 'done', text: 'Nothing to note about Call' })]);
    expect(await store.getJournalEntries(DAY, DAY)).toEqual([]);
    expect((await appointmentQuestions(DAY))[0].answered).toBe(true);

    expect(await registry.undoAction(/** @type {string} */ (lines[0].actionId))).toEqual({ ok: true });
    expect((await appointmentQuestions(DAY))[0].answered).toBe(false);
  });

  it('asks again once the note is taken back, its entry and link gone', async () => {
    const call = await appointment('Call', DAY, '09:00');
    const { lines } = await checkin.answerCheckin(DAY, [{ questionId: 'appointment:' + call.id, value: { text: 'Went long' } }]);
    expect(await registry.undoAction(/** @type {string} */ (lines[0].actionId))).toEqual({ ok: true });
    expect(await store.getJournalEntries(DAY, DAY)).toEqual([]);
    expect(await store.getLinks({ to: call.id, rel: 'about' })).toEqual([]);
    expect((await appointmentQuestions(DAY))[0].answered).toBe(false);
  });

  it('refuses an answer that is neither a line nor nothing to note, and an appointment the day does not ask', async () => {
    const call = await appointment('Call', DAY, '09:00');
    const later = await appointment('Later', DAY, '18:00');
    const { lines } = await checkin.answerCheckin(DAY, [
      { questionId: 'appointment:' + call.id, value: { done: true } },
      { questionId: 'appointment:' + later.id, value: { none: true } },
    ]);
    expect(lines.map((line) => line.status)).toEqual(['rejected', 'rejected']);
  });

  it('keeps the day from being filled until it is answered, in the week strip too', async () => {
    const call = await appointment('Call', YESTERDAY, '09:00');
    const before = (await checkin.checkinWeekFor(DAY)).find((day) => day.day === YESTERDAY);
    await checkin.answerCheckin(YESTERDAY, [{ questionId: 'appointment:' + call.id, value: { none: true } }]);
    const after = (await checkin.checkinWeekFor(DAY)).find((day) => day.day === YESTERDAY);
    expect(after?.total).toBe(before?.total);
    expect(after?.answered).toBe((before?.answered ?? 0) + 1);
  });
});
