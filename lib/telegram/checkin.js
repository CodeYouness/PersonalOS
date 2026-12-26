/**
 * The check-in answered by tapping, in the chat (ADR 0103): what each step
 * of it shows, and what a tap files. The reminder is the message; every tap
 * edits it in place to the next step, so the evening is one message and a
 * reply to it is still that day's open answer (ADR 0068).
 *
 * It owns no rule of the check-in. The questions are `questionsFor`'s and
 * the answers go through `answerCheckin`, as the panel's do; no model is
 * reached from here (rule 3).
 *
 * ## A button says everything it does
 *
 * Nothing is kept between taps. A button carries the day and the whole
 * answer -- "this habit is done", never "the other way round" -- so a tap
 * Telegram delivers twice says the same thing twice and is filed once, and a
 * tap on last night's message answers last night. Telegram allows 64 bytes:
 *
 *     ci:<YYYYMMDD>:<verb>[:<argument>[:<argument>]]
 *
 * What comes back is checked like any input: a button this module cannot
 * read files nothing.
 */

import { undoAction } from '../actions/registry.js';
import { answerCheckin, questionsFor } from '../checkin/day.js';
import { isDayKey, today } from '../domain/dates.js';
import { DAY_READING_SCALE } from '../domain/day-readings.js';
import { isTimeArea, isTimeMinutes, TIME_AREA_KEYS } from '../domain/day-time.js';
import { isRequired } from '../domain/derive/checkin.js';
import { formatMinutes } from '../domain/format.js';
import { HABIT_SKIP_REASON_KEYS, isHabitSkipReason } from '../domain/habit-skip.js';
import { getActionRecord, getDailyLog } from '../store.js';
import { confirmReminder } from './reminder-runs.js';
import { AREA_NAMES, CHECKIN_TEXTS, SKIP_REASON_NAMES } from './texts.js';

/**
 * @typedef {import('./transport.js').Keyboard} Keyboard
 * @typedef {import('../domain/derive/checkin.js').Question} Question
 */

/**
 * What a tap leads to: the message as it now reads, and the short notice
 * Telegram shows over the chat, null for none. A null `text` leaves the
 * message as it is.
 *
 * @typedef {{ text: string | null, keyboard: Keyboard, notice: string | null }} TapReply
 */

/** The steps, in the order they are asked. */
const STEPS = Object.freeze(['habits', 'reasons', 'appointments', 'mood', 'energy', 'time', 'end']);

/** What an area is offered, in minutes; anything else is said in the app. */
export const TIME_CHOICES = Object.freeze([30, 60, 90, 120, 180, 240, 300, 360, 420, 480, 540, 600]);

const PREFIX = 'ci';

/**
 * @param {string} day
 * @param {...(string | number)} parts
 */
const dataFor = (day, ...parts) => [PREFIX, day.replaceAll('-', ''), ...parts].join(':');

/**
 * @template T
 * @param {readonly T[]} items
 * @param {number} size
 * @returns {T[][]}
 */
function rowsOf(items, size) {
  /** @type {T[][]} */
  const rows = [];
  for (let index = 0; index < items.length; index += size) rows.push(items.slice(index, index + size));
  return rows;
}

/**
 * The buttons under the reminder. Fixed words; the day is only in what they
 * carry back.
 *
 * @param {string} day
 * @returns {Keyboard}
 */
export function reminderKeyboard(day) {
  return [[
    { text: CHECKIN_TEXTS.start, data: dataFor(day, 'go', 'habits') },
    { text: CHECKIN_TEXTS.notTonight, data: dataFor(day, 'no') },
  ]];
}

/**
 * @param {readonly Question[]} questions
 * @param {Question['kind']} kind
 */
const openOf = (questions, kind) => questions.filter((question) => question.kind === kind && !question.answered);

/**
 * Whether the day still has something to say at a step.
 *
 * @param {string} step
 * @param {readonly Question[]} questions
 * @returns {boolean}
 */
function isOpen(step, questions) {
  if (step === 'end') return true;
  if (step === 'habits' || step === 'reasons') return openOf(questions, 'habit').length > 0;
  const kind = step === 'appointments' ? 'appointment' : /** @type {Question['kind']} */ (step);
  return openOf(questions, kind).length > 0;
}

/**
 * The message at the first step, from `from` on, the day has not answered.
 *
 * @param {string} day
 * @param {string} from one of STEPS
 * @returns {Promise<{ text: string, keyboard: Keyboard }>}
 */
async function viewFrom(day, from) {
  const { questions, done } = await questionsFor(day);
  const step = STEPS.slice(STEPS.indexOf(from)).find((candidate) => isOpen(candidate, questions)) ?? 'end';
  /** @param {string} next */
  const onward = (next) => ({ text: CHECKIN_TEXTS.next, data: dataFor(day, 'go', next) });

  switch (step) {
    case 'habits':
      return {
        text: CHECKIN_TEXTS.habits,
        keyboard: [
          ...openOf(questions, 'habit').map((question) => [{
            text: question.label + (typeof question.target === 'number' ? ' (' + question.target + ')' : ''),
            data: dataFor(day, 'h', question.subjectId ?? ''),
          }]),
          [{ text: CHECKIN_TEXTS.noMore, data: dataFor(day, 'go', 'reasons') }],
        ],
      };
    case 'reasons':
      return {
        text: CHECKIN_TEXTS.reasons + '\n' + openOf(questions, 'habit').map((question) => '\u2022 ' + question.label).join('\n'),
        keyboard: [
          ...rowsOf(HABIT_SKIP_REASON_KEYS.map((reason) => ({ text: SKIP_REASON_NAMES[reason], data: dataFor(day, 'r', reason) })), 2),
          [onward('appointments')],
        ],
      };
    case 'appointments': {
      const [question] = openOf(questions, 'appointment');
      return {
        text: CHECKIN_TEXTS.appointment + '\n\u2022 ' + (question.startTime === undefined ? '' : question.startTime + ' ') + question.label,
        keyboard: [[{ text: CHECKIN_TEXTS.nothingToNote, data: dataFor(day, 'a', question.subjectId ?? '') }, onward('mood')]],
      };
    }
    case 'mood':
    case 'energy':
      return {
        text: CHECKIN_TEXTS[step],
        keyboard: [
          DAY_READING_SCALE.map((value) => ({ text: String(value), data: dataFor(day, step === 'mood' ? 'm' : 'e', value) })),
          [onward(step === 'mood' ? 'energy' : 'time')],
        ],
      };
    case 'time':
      return timeView(day);
    default: {
      const left = [...new Set(questions.filter((question) => !question.answered && isRequired(question)).map((question) => CHECKIN_TEXTS.kinds[question.kind]))];
      return done
        ? { text: CHECKIN_TEXTS.done + '\n' + CHECKIN_TEXTS.addNote, keyboard: [] }
        : {
          text: CHECKIN_TEXTS.saved + ' ' + left.join(', ') + '.\n' + CHECKIN_TEXTS.addNote,
          keyboard: [[{ text: CHECKIN_TEXTS.resume, data: dataFor(day, 'go', 'habits') }]],
        };
    }
  }
}

/**
 * The time step: every area with what the day holds for it.
 *
 * @param {string} day
 * @returns {Promise<{ text: string, keyboard: Keyboard }>}
 */
async function timeView(day) {
  const { time } = await getDailyLog(day);
  return {
    text: CHECKIN_TEXTS.time,
    keyboard: [
      ...rowsOf(TIME_AREA_KEYS.map((area) => ({
        text: AREA_NAMES[area] + ((time?.[area] ?? 0) > 0 ? ' ' + formatMinutes(/** @type {any} */ (time)[area]) : ''),
        data: dataFor(day, 'p', area),
      })), 2),
      [
        ...(time === null ? [{ text: CHECKIN_TEXTS.noTime, data: dataFor(day, 'n') }] : []),
        { text: CHECKIN_TEXTS.next, data: dataFor(day, 'go', 'end') },
      ],
    ],
  };
}

/**
 * How long one area took.
 *
 * @param {string} day
 * @param {string} area
 * @returns {{ text: string, keyboard: Keyboard }}
 */
function areaView(day, area) {
  return {
    text: CHECKIN_TEXTS.howLong + ' ' + AREA_NAMES[area] + '?',
    keyboard: [
      ...rowsOf(TIME_CHOICES.map((minutes) => ({ text: formatMinutes(minutes), data: dataFor(day, 't', area, minutes) })), 4),
      [{ text: CHECKIN_TEXTS.none, data: dataFor(day, 't', area, 0) }, { text: CHECKIN_TEXTS.back, data: dataFor(day, 'w') }],
    ],
  };
}

/**
 * What a button carries, or null when it is not one this module wrote: a
 * day to come is refused too, since no check-in is open for it.
 *
 * @param {string} data
 * @returns {{ day: string, verb: string, args: string[] } | null}
 */
function parse(data) {
  const [prefix, compact = '', verb = '', ...args] = data.split(':');
  const day = compact.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
  if (prefix !== PREFIX || !isDayKey(day) || day > today()) return null;
  return { day, verb, args };
}

/**
 * The answers a button gives, on the questions the day still asks: none when
 * the day already says it, so the same tap twice is filed once. Null when
 * the button gives no answer this module knows.
 *
 * @param {{ day: string, verb: string, args: string[] }} tap
 * @returns {Promise<{ answers: import('../checkin/day.js').Answer[], next: string } | null>}
 */
async function answersOf({ day, verb, args: [first = '', second = ''] }) {
  const { questions } = await questionsFor(day);
  switch (verb) {
    case 'h':
      return { answers: openOf(questions, 'habit').filter((question) => question.subjectId === first).map((question) => ({ questionId: question.id, value: { done: true } })), next: 'habits' };
    case 'r':
      if (!isHabitSkipReason(first)) return null;
      return { answers: openOf(questions, 'habit').map((question) => ({ questionId: question.id, value: { skip: first } })), next: 'appointments' };
    case 'a':
      return { answers: openOf(questions, 'appointment').filter((question) => question.subjectId === first).map((question) => ({ questionId: question.id, value: { none: true } })), next: 'appointments' };
    case 'm':
    case 'e': {
      const kind = verb === 'm' ? 'mood' : 'energy';
      const value = Number(first);
      if (!DAY_READING_SCALE.includes(value)) return null;
      const held = (await getDailyLog(day))[kind];
      return { answers: held === value ? [] : [{ questionId: kind, value: { value } }], next: verb === 'm' ? 'energy' : 'time' };
    }
    case 't': {
      const minutes = second === '' ? NaN : Number(second);
      if (!isTimeArea(first) || !isTimeMinutes(minutes)) return null;
      const held = (await getDailyLog(day)).time?.[first] ?? 0;
      return { answers: held === minutes ? [] : [{ questionId: 'time', value: { areas: { [first]: minutes } } }], next: 'time' };
    }
    case 'n':
      return { answers: openOf(questions, 'time').map((question) => ({ questionId: question.id, value: { none: true } })), next: 'end' };
    default:
      return null;
  }
}

/** The step an undone answer belongs to, by its action. @type {Readonly<Record<string, string>>} */
const STEP_OF = Object.freeze({
  'habit.set': 'habits', 'habit.skip': 'habits', 'appointment.none': 'appointments', 'mood.set': 'mood', 'energy.set': 'energy', 'time.set': 'time', 'time.none': 'time',
});

/**
 * Takes back one answer this check-in gave, by its action's id: undone
 * already is as good as undone now. An action that is not this day's
 * check-in's is not this button's to touch.
 *
 * @param {string} day
 * @param {string} actionId
 * @returns {Promise<TapReply | null>}
 */
async function undo(day, actionId) {
  const record = await getActionRecord(actionId);
  if (record === null || record.day !== day || record.origin.type !== 'checkin' || !Object.hasOwn(STEP_OF, record.name)) return null;
  const result = await undoAction(actionId);
  const undone = result.ok || result.reason === 'already-undone';
  return { ...(await viewFrom(day, STEP_OF[record.name])), notice: undone ? CHECKIN_TEXTS.undone : CHECKIN_TEXTS.notUndone };
}

/**
 * A tap on one of the check-in's buttons: what it says is filed, and the
 * message moves to what the day still asks. An answer the check-in refuses
 * leaves the step as it is and says so; only one filed alone offers to be
 * taken back.
 *
 * @param {string} data what the button carried
 * @param {number | null} [messageId] the message it is under: a tap says that
 *   message arrived, whatever its send heard (ADR 0105)
 * @returns {Promise<TapReply>}
 */
export async function handleCheckinTap(data, messageId = null) {
  /** @type {TapReply} */
  const unknown = { text: null, keyboard: [], notice: CHECKIN_TEXTS.unknownTap };
  const tap = parse(data);
  if (tap === null) return unknown;
  const { day, verb, args: [first = ''] } = tap;
  if (messageId !== null) await confirmReminder(day, messageId);

  if (verb === 'no') {
    return { text: CHECKIN_TEXTS.tomorrow, keyboard: [[{ text: CHECKIN_TEXTS.resume, data: dataFor(day, 'go', 'habits') }]], notice: null };
  }
  if (verb === 'go') return STEPS.includes(first) ? { ...(await viewFrom(day, first)), notice: null } : unknown;
  if (verb === 'w') return { ...(await timeView(day)), notice: null };
  if (verb === 'p') return isTimeArea(first) ? { ...areaView(day, first), notice: null } : unknown;
  if (verb === 'u') return (await undo(day, first)) ?? unknown;

  const given = await answersOf(tap);
  if (given === null) return unknown;
  const { lines } = given.answers.length === 0 ? { lines: [] } : await answerCheckin(day, given.answers);
  const refused = lines.some((line) => line.status !== 'done');
  // Time takes several areas, so its step stays until Next.
  const view = given.next === 'time' && verb === 't' ? await timeView(day) : await viewFrom(day, given.next);
  const [only] = lines;
  const undoRow = lines.length === 1 && only.status === 'done' && only.actionId !== null
    ? [[{ text: CHECKIN_TEXTS.undo, data: dataFor(day, 'u', only.actionId) }]]
    : [];
  return { text: view.text, keyboard: [...view.keyboard, ...undoRow], notice: refused ? CHECKIN_TEXTS.notSaved : null };
}
