/**
 * The address of the check-in form (ADR 0111): the static page, and after the
 * `#` everything it asks. A fragment is not sent to the server a page is on,
 * so whoever hosts the page never sees a habit's name; Telegram, which
 * carries the button, does, as it does with the step-by-step check-in's.
 *
 * It holds the habits with their weekdays and three days of appointments,
 * not one evening's questions, so a button left in the chat still asks the
 * right thing the day after, with the Mac asleep. It reaches no model.
 */

import { createHash } from 'node:crypto';

import { limits } from '../../personalos.config.js';
import { env } from '../config/env.js';
import { shiftDayKey, today } from '../domain/dates.js';
import { TIME_AREA_KEYS } from '../domain/day-time.js';
import { countedFromArea, currentPeriod, isActiveOn } from '../domain/derive/habits.js';
import { HABIT_SKIP_REASON_KEYS } from '../domain/habit-skip.js';
import { getAppointments, getProfile } from '../store.js';
import { AREA_NAMES, SKIP_REASON_NAMES } from './texts.js';

/** How much of an id's digest names it in the form: an id itself is 40 characters. */
const KEY_CHARS = 8;

/**
 * The short name of a record in the form and in what it sends back.
 *
 * @param {string} id
 * @returns {string}
 */
export function formKey(id) {
  return createHash('sha256').update(id).digest('hex').slice(0, KEY_CHARS);
}

/**
 * @param {{
 *   base: string,
 *   habits: readonly import('../domain/types.js').Habit[],
 *   appointments: readonly import('../domain/types.js').Appointment[],
 *   day: string,
 *   timezone: string,
 *   maxChars?: number,
 * }} input `day` is today
 * @returns {string}
 */
export function formUrlFor({ base, habits, appointments, day, timezone, maxChars = limits.telegramFormUrlMaxChars }) {
  const days = [shiftDayKey(day, -1), day, shiftDayKey(day, 1)];
  const near = appointments
    .filter((appointment) => days.includes(appointment.date) && appointment.confirmed !== false)
    .sort((left, right) => (left.date + left.startTime).localeCompare(right.date + right.startTime))
    .map((appointment) => [formKey(appointment.id), appointment.date, appointment.startTime, appointment.title]);
  const asked = habits
    .filter((habit) => isActiveOn(habit, day) && countedFromArea(habit) === null)
    .map((habit) => {
      const { days: weekdays, target } = currentPeriod(habit);
      return [formKey(habit.id), habit.label, weekdays.join(''), habit.type === 'counter' ? target : null];
    });

  /** @param {typeof near} a */
  const urlWith = (a) => {
    const payload = {
      v: 1, z: timezone, h: asked, a,
      t: TIME_AREA_KEYS.map((area) => [area, AREA_NAMES[area]]),
      r: HABIT_SKIP_REASON_KEYS.map((reason) => [reason, SKIP_REASON_NAMES[reason]]),
    };
    return base + '/#ci.' + Buffer.from(JSON.stringify(payload)).toString('base64url');
  };
  // The appointments furthest ahead go first: the app still asks about them.
  let url = urlWith(near);
  while (url.length > maxChars && near.length > 0) {
    near.pop();
    url = urlWith(near);
  }
  return url;
}

/**
 * The form's address as the data says now, or null when no page is
 * configured: the check-in is then the step-by-step one.
 *
 * @returns {Promise<string | null>}
 */
export async function checkinFormUrl() {
  if (env.telegramFormUrl === null) return null;
  const [{ habits }, appointments] = await Promise.all([getProfile(), getAppointments()]);
  return formUrlFor({ base: env.telegramFormUrl, habits, appointments, day: today(), timezone: env.timezone });
}
