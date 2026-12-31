/**
 * What the check-in form knows and what it sends (ADR 0111), with no DOM: the
 * page (form.js) draws it, and the tests read back what
 * lib/telegram/form-link.js wrote. It runs in the phone's browser, so it
 * imports nothing.
 */

/** Telegram's limit for what a form sends back, in bytes. */
export const MAX_BYTES = 4096;

/** Before this hour of the night the form opens on the day just ended. */
const NIGHT_ENDS_AT = 5;

/**
 * @typedef {object} Payload
 * @property {1} v
 * @property {string} z the time zone that says what day it is
 * @property {[key: string, label: string, days: string, target: number | null][]} h
 *   the habits; `days` the ISO weekdays each is for, as digits
 * @property {[key: string, day: string, start: string, title: string][]} a
 * @property {[area: string, name: string][]} t
 * @property {[reason: string, name: string][]} r
 */

/**
 * What the button carried, or null. Telegram adds its own parameters after
 * the fragment, so only the marked part is read. A fragment is never sent to
 * the server a page is on.
 *
 * @param {string} hash
 * @returns {Payload | null}
 */
export function readPayload(hash) {
  const found = /^#ci\.([A-Za-z0-9_-]+)/.exec(hash);
  if (found === null) return null;
  try {
    const binary = atob(found[1].replaceAll('-', '+').replaceAll('_', '/'));
    const payload = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0))));
    return payload?.v === 1 ? payload : null;
  } catch {
    return null;
  }
}

/** @param {string} day @param {number} by */
function shift(day, by) {
  const [year, month, date] = day.split('-').map(Number);
  const moved = new Date(Date.UTC(year, month - 1, date + by));
  return [moved.getUTCFullYear(), moved.getUTCMonth() + 1, moved.getUTCDate()].map((part) => String(part).padStart(2, '0')).join('-');
}

/**
 * Today and yesterday in the user's zone, which of the two the form opens
 * on, and the time now.
 *
 * @param {string} zone
 * @param {Date} [now]
 */
export function daysAt(zone, now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map(({ type, value }) => [type, value]));
  const today = parts.year + '-' + parts.month + '-' + parts.day;
  const yesterday = shift(today, -1);
  return { today, yesterday, opensOn: Number(parts.hour) < NIGHT_ENDS_AT ? yesterday : today, time: parts.hour + ':' + parts.minute };
}

/**
 * What the form asks for a day: its habits by weekday, and the appointments
 * that have started.
 *
 * @param {Payload} payload
 * @param {string} day
 * @param {{ today: string, time: string }} now
 */
export function questionsOn(payload, day, now) {
  const [year, month, date] = day.split('-').map(Number);
  const weekday = String(new Date(Date.UTC(year, month - 1, date)).getUTCDay() || 7);
  return {
    habits: payload.h.filter(([, , days]) => days.includes(weekday)),
    appointments: payload.a.filter(([, on, start]) => on === day && (day < now.today || start <= now.time)),
  };
}

/**
 * @typedef {object} Filled what the form holds
 * @property {string} day
 * @property {string[]} done the keys of the habits ticked
 * @property {string[]} left the keys of the habits shown and not ticked
 * @property {string | null} reason one reason for every habit left
 * @property {Record<string, string | null>} appointments a note by key; null for nothing to note
 * @property {number | null} mood
 * @property {number | null} energy
 * @property {Record<string, number>} time minutes by area
 * @property {boolean} noTime
 * @property {string} note
 */

/**
 * The message the form sends, with only what was answered: what is left
 * empty changes nothing.
 *
 * @param {Filled} filled
 * @returns {string | null} null when nothing was answered
 */
export function messageOf(filled) {
  const time = Object.fromEntries(Object.entries(filled.time).filter(([, minutes]) => minutes > 0));
  const appointments = Object.entries(filled.appointments).map(([key, note]) => [key, note === null ? '' : note.trim()]);
  const note = filled.note.trim();
  const answers = {
    ...(filled.done.length > 0 ? { h: filled.done } : {}),
    ...(filled.reason !== null && filled.left.length > 0 ? { u: filled.left, r: filled.reason } : {}),
    ...(appointments.length > 0 ? { a: appointments } : {}),
    ...(filled.mood === null ? {} : { m: filled.mood }),
    ...(filled.energy === null ? {} : { e: filled.energy }),
    ...(Object.keys(time).length > 0 ? { t: time } : filled.noTime ? { n: 1 } : {}),
    ...(note === '' ? {} : { o: note }),
  };
  return Object.keys(answers).length === 0 ? null : JSON.stringify({ v: 1, d: filled.day, ...answers });
}

/** @param {string} message */
export const fits = (message) => new TextEncoder().encode(message).length <= MAX_BYTES;
