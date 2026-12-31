/**
 * What the check-in form sent back (ADR 0111), filed. Telegram keeps it until
 * the Mac wakes, up to a day, so it can arrive long after it was filled in:
 * it says its own day.
 *
 * It owns no rule of the check-in: the questions are `questionsFor`'s and
 * the answers go through `answerCheckin`. Only what the day still asks is
 * filed, so a form delivered twice is filed once, and a habit left unticked
 * never undoes one ticked in the app. The notes are read as the app reads
 * them, by the small model, after they are kept.
 *
 * What arrives is checked like any input: a client can send anything here.
 */

import { answerCheckin, questionsFor } from '../checkin/day.js';
import { readOpenAnswer } from '../checkin/interpret.js';
import { CHECKIN_WEEK_DAYS, isRequired } from '../domain/derive/checkin.js';
import { dayKeysEndingAt, today } from '../domain/dates.js';
import { DAY_READING_SCALE } from '../domain/day-readings.js';
import { isTimeArea, isTimeMinutes } from '../domain/day-time.js';
import { isHabitSkipReason } from '../domain/habit-skip.js';
import { findJournalEntryByClientId, getDailyLog } from '../store.js';
import { checkinFormUrl, formKey } from './form-link.js';
import { CHECKIN_TEXTS, FORM_TEXTS } from './texts.js';

/**
 * A reply that leaves the form's button in the chat, fresh.
 *
 * @typedef {{ text: string, formUrl: string | null }} FormReply
 */

/**
 * @param {string} data
 * @returns {Record<string, any> | null}
 */
function parse(data) {
  let sent;
  try {
    sent = JSON.parse(data);
  } catch {
    return null;
  }
  if (sent === null || typeof sent !== 'object' || sent.v !== 1) return null;
  return dayKeysEndingAt(CHECKIN_WEEK_DAYS, today()).includes(sent.d) ? sent : null;
}

/** @param {unknown} value @returns {unknown[]} */
const listOf = (value) => (Array.isArray(value) ? value : []);

/**
 * The answers a form gives, on what the day still asks.
 *
 * @param {Record<string, any>} sent
 * @param {string} clientId the note's, so one delivered twice is kept once
 * @returns {Promise<import('../checkin/day.js').Answer[]>}
 */
async function answersOf(sent, clientId) {
  const [{ questions }, log] = await Promise.all([questionsFor(sent.d), getDailyLog(sent.d)]);
  const open = questions.filter((question) => !question.answered);
  /** @type {import('../checkin/day.js').Answer[]} */
  const answers = [];

  const done = listOf(sent.h);
  const left = isHabitSkipReason(sent.r) ? listOf(sent.u) : [];
  const notes = new Map(listOf(sent.a).filter(Array.isArray).map(([key, text]) => [key, text]));
  for (const question of open) {
    if (question.subjectId === undefined) continue;
    const key = formKey(question.subjectId);
    if (question.kind === 'habit') {
      if (done.includes(key)) answers.push({ questionId: question.id, value: { done: true } });
      else if (left.includes(key)) answers.push({ questionId: question.id, value: { skip: sent.r } });
    }
    if (question.kind === 'appointment' && typeof notes.get(key) === 'string') {
      const text = notes.get(key).trim();
      answers.push({ questionId: question.id, value: text === '' ? { none: true } : { text } });
    }
  }

  if (DAY_READING_SCALE.includes(sent.m) && log.mood !== sent.m) answers.push({ questionId: 'mood', value: { value: sent.m } });
  if (DAY_READING_SCALE.includes(sent.e) && log.energy !== sent.e) answers.push({ questionId: 'energy', value: { value: sent.e } });

  const areas = Object.fromEntries(Object.entries(sent.t ?? {}).filter(([area, minutes]) =>
    isTimeArea(area) && isTimeMinutes(minutes) && /** @type {number} */ (minutes) > 0 && (log.time?.[area] ?? 0) !== minutes));
  if (Object.keys(areas).length > 0) answers.push({ questionId: 'time', value: { areas } });
  else if (sent.n === 1 && open.some((question) => question.kind === 'time')) answers.push({ questionId: 'time', value: { none: true } });

  // Last, so what was ticked is not read again from the words.
  if (typeof sent.o === 'string' && sent.o.trim() !== '' && (await findJournalEntryByClientId(clientId)) === null) {
    answers.push({ questionId: 'open', value: { text: sent.o.trim() } });
  }
  return answers;
}

/**
 * Files a form and says what the day still asks.
 *
 * @param {{ updateId: number, data: string }} form
 * @returns {Promise<FormReply>}
 */
export async function handleCheckinForm({ updateId, data }) {
  const sent = parse(data);
  if (sent === null) return { text: FORM_TEXTS.unknown, formUrl: await checkinFormUrl() };

  const clientId = 'telegram:' + updateId;
  const answers = await answersOf(sent, clientId);
  const { lines } = answers.length === 0 ? { lines: [] } : await answerCheckin(sent.d, answers, { readOpenAnswer, clientId });
  const { questions, done } = await questionsFor(sent.d);
  const left = [...new Set(questions.filter((question) => !question.answered && isRequired(question)).map((question) => CHECKIN_TEXTS.kinds[question.kind]))];
  const [, month, date] = sent.d.split('-');
  const text = [
    done ? FORM_TEXTS.done : FORM_TEXTS.saved + ' ' + left.join(', ') + '.',
    FORM_TEXTS.day + ' ' + date + '/' + month + '.',
    ...(lines.some((line) => line.status === 'rejected' || line.status === 'failed') ? [FORM_TEXTS.partly] : []),
  ].join(' ');
  return { text, formUrl: await checkinFormUrl() };
}

/**
 * The answer to /checkin: the button, whenever it is asked for.
 *
 * @returns {Promise<FormReply>}
 */
export async function formOnRequest() {
  const formUrl = await checkinFormUrl();
  return { text: formUrl === null ? FORM_TEXTS.off : FORM_TEXTS.ready, formUrl };
}
