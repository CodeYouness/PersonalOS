/**
 * Calendar sync (ticket #31, ADR 0014). Pulls one or more iCal feeds -- a
 * Google secret address, an iCloud public calendar (ADR 0097) -- into
 * `Appointment` records; never called during a render (ADR 0010) -- only
 * `scripts/sync-calendar.js` and the scheduled job call `sync()`, and only
 * this module reads `env.calendarIcalUrls`.
 *
 * `syncFromIcs` is the testable core: given raw iCal text and a store, it
 * never touches the network, which is what lets the test suite exercise the
 * real write path against a fixture feed instead of a mock standing in for
 * it.
 */

import ical from 'node-ical';

import { limits, ORIGIN_SOURCES } from '../../../personalos.config.js';
import { env } from '../../config/env.js';
import { formatTimeInZone, shiftDayKey, toDayKey, today } from '../../domain/dates.js';

export const name = ORIGIN_SOURCES.googleCalendar;

/** A feed no answer came back from: the network, not the feed. Trying again may work. */
export class CalendarUnreachableError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'CalendarUnreachableError';
  }
}

/** @returns {boolean} */
export function isConfigured() {
  return env.calendarIcalUrls.length > 0;
}

/**
 * @param {string | readonly string[]} icsText one feed, or every feed of the
 *   run: an appointment missing from all of them is the one that was dropped
 * @param {{ store: typeof import('../../store.js') }} context only `store`
 *   is used -- accepting the full `SyncContext` here would claim a dependency
 *   on `timezone`/`baseCurrency` this module never reads (it goes straight
 *   to `env`/`dates.js`, same as `classify.js` does).
 * @returns {Promise<import('../contract.js').SyncResult>}
 */
export async function syncFromIcs(icsText, context) {
  const { store } = context;
  const texts = typeof icsText === 'string' ? [icsText] : icsText;
  /** @type {Array<import('node-ical').CalendarComponent | undefined>} */
  const components = [];
  for (const text of texts) components.push(...Object.values(await ical.async.parseICS(text)));
  const windowStart = today();
  const windowEnd = shiftDayKey(windowStart, limits.calendarWindowDays - 1);
  // .between() takes actual instants, not day keys; pad a day on each side
  // so a timezone offset near midnight cannot exclude a real in-window
  // occurrence -- toDayKey() below is what makes the actual cut, precisely.
  const betweenFrom = new Date(shiftDayKey(windowStart, -1) + 'T00:00:00.000Z');
  const betweenTo = new Date(shiftDayKey(windowEnd, 2) + 'T00:00:00.000Z');

  let written = 0;
  let skipped = 0;
  /** @type {string[]} */
  const warnings = [];
  /** @type {Set<string>} externalIds this run actually wrote */
  const seen = new Set();

  /**
   * @param {string} externalId
   * @param {string} title
   * @param {Date} start
   * @param {Date | null} end
   */
  const upsertOccurrence = async (externalId, title, start, end) => {
    const date = toDayKey(start);
    if (date < windowStart || date > windowEnd) return;
    if (end && toDayKey(end) !== date) {
      skipped += 1;
      warnings.push('skipped multi-day event ' + externalId + ' (' + title + ')');
      return;
    }
    await store.upsertAppointmentByOrigin({
      title: title || 'Untitled event',
      date,
      startTime: formatTime(start),
      endTime: end ? formatTime(end) : null,
      origin: { source: name, externalId, syncedAt: new Date().toISOString() },
    });
    written += 1;
    seen.add(externalId);
  };

  for (const event of components) {
    if (event === undefined || event.type !== 'VEVENT') continue;
    const title = textValue(event.summary);

    if (event.datetype === 'date') {
      skipped += 1;
      warnings.push('skipped all-day event ' + event.uid + ' (' + title + ')');
      continue;
    }

    // Cancelled: not written, so the pass below treats it as dropped.
    if (isCancelled(event)) continue;

    if (event.rrule) {
      // What the series says about single occurrences: the ones it excludes
      // (EXDATE), and the ones replaced by an event of their own
      // (RECURRENCE-ID) -- moved, retitled or cancelled.
      const excluded = new Set(Object.values(event.exdate ?? {}).map((date) => date.getTime()));
      /** @type {Map<number, Occurrence>} */
      const replaced = new Map();
      for (const override of /** @type {Occurrence[]} */ (Object.values(event.recurrences ?? {}))) {
        if (override.recurrenceid instanceof Date) replaced.set(override.recurrenceid.getTime(), override);
      }
      /**
       * The occurrence as its replacement has it, under the id of the
       * occurrence it replaces: a note written on it follows it to its new day.
       *
       * @param {Date} original
       * @param {Occurrence} override
       */
      const upsertReplaced = async (original, override) => {
        if (isCancelled(override)) return;
        const externalId = event.uid + '#' + toDayKey(original);
        const overrideTitle = textValue(override.summary);
        if (override.datetype === 'date') {
          skipped += 1;
          warnings.push('skipped all-day event ' + externalId + ' (' + overrideTitle + ')');
          return;
        }
        await upsertOccurrence(externalId, overrideTitle, override.start, override.end ?? null);
      };

      const durationMs = event.end ? event.end.getTime() - event.start.getTime() : 0;
      for (const occurrenceStart of event.rrule.between(betweenFrom, betweenTo, true)) {
        if (excluded.has(occurrenceStart.getTime())) continue;
        const override = replaced.get(occurrenceStart.getTime());
        if (override !== undefined) {
          replaced.delete(occurrenceStart.getTime());
          await upsertReplaced(occurrenceStart, override);
          continue;
        }
        const occurrenceEnd = durationMs > 0 ? new Date(occurrenceStart.getTime() + durationMs) : null;
        await upsertOccurrence(event.uid + '#' + toDayKey(occurrenceStart), title, occurrenceStart, occurrenceEnd);
      }
      // An occurrence from outside the window, moved into it.
      for (const [original, override] of replaced) await upsertReplaced(new Date(original), override);
      continue;
    }

    await upsertOccurrence(event.uid, title, event.start, event.end ?? null);
  }

  // Only an appointment dated inside the window this run actually asked the
  // source about can be "confirmed missing" -- one that has simply aged into
  // the past, or sits beyond the window, was never this run's question.
  const previouslySynced = (await store.getAppointments()).filter(
    (appointment) =>
      appointment.origin?.source === name && appointment.date >= windowStart && appointment.date <= windowEnd
  );
  for (const appointment of previouslySynced) {
    const externalId = /** @type {{ externalId: string }} */ (appointment.origin).externalId;
    if (seen.has(externalId)) continue;

    const links = await store.getLinks({ from: appointment.id });
    if (appointment.note !== '' || links.length > 0) {
      if (appointment.confirmed) {
        await store.updateAppointment(appointment.id, { confirmed: false });
      }
      warnings.push(
        'kept ' + externalId + ' (' + appointment.id + '), flagged unconfirmed -- source dropped it but it has a note or link'
      );
    } else {
      await store.deleteAppointment(appointment.id);
      warnings.push('deleted ' + externalId + ' (' + appointment.id + ') -- source dropped it, untouched');
    }
  }

  const syncedAt = new Date().toISOString();
  await store.recordEvent({ type: 'appointment.synced', subject: null, payload: { written, skipped } });
  return { written, skipped, warnings, syncedAt };
}

/**
 * One occurrence of a series as an event of its own: what is read of it.
 *
 * @typedef {object} Occurrence
 * @property {Date} start
 * @property {Date} [end]
 * @property {string} [datetype]
 * @property {import('node-ical').ParameterValue} [summary]
 * @property {unknown} [status]
 * @property {unknown} [recurrenceid]
 */

/**
 * @param {{ status?: unknown }} event
 * @returns {boolean} whether the source marks it cancelled
 */
function isCancelled(event) {
  return typeof event.status === 'string' && event.status.toUpperCase() === 'CANCELLED';
}

/**
 * node-ical returns a plain string for an unparameterized property, or
 * `{val, params}` when the source attached one (e.g. `SUMMARY;LANGUAGE=it:`).
 *
 * @param {import('node-ical').ParameterValue | undefined} value
 * @returns {string}
 */
function textValue(value) {
  if (value === undefined) return '';
  return typeof value === 'string' ? value : value.val;
}

/**
 * The wall-clock time a user in `env.timezone` would read off this instant.
 * node-ical already resolves a TZID-qualified DTSTART to the correct UTC
 * instant; reading `getUTCHours()` off that would print the UTC hour, not
 * the user's -- off by the zone's offset, same mistake `dates.js` exists to
 * prevent for the date half.
 *
 * @param {Date} instant
 * @returns {string} HH:MM, 24-hour
 */
function formatTime(instant) {
  return formatTimeInZone(instant, env.timezone);
}

/**
 * Fetches every feed, then syncs them as one run. A feed that fails fails the
 * run before anything is written: syncing the others alone would read every
 * appointment of the failed feed as dropped and delete it.
 *
 * @param {readonly string[]} urls
 * @param {import('../contract.js').SyncContext} context
 * @returns {Promise<import('../contract.js').SyncResult>}
 */
export async function syncFromUrls(urls, context) {
  if (urls.length === 0) {
    throw new Error('calendar sync ran with no GOOGLE_CALENDAR_ICAL_URL configured');
  }
  /** @type {string[]} */
  const texts = [];
  for (const [index, url] of urls.entries()) {
    // The address is a password: the error names the feed by position.
    const feed = 'feed ' + (index + 1) + ' of ' + urls.length;
    let response;
    try {
      response = await fetch(url);
    } catch (error) {
      throw new CalendarUnreachableError('failed to fetch calendar ' + feed + ': ' + (error instanceof Error ? error.message : String(error)));
    }
    if (!response.ok) {
      throw new Error('failed to fetch calendar ' + feed + ': HTTP ' + response.status);
    }
    texts.push(await response.text());
  }
  return syncFromIcs(texts, context);
}

/**
 * @param {import('../contract.js').SyncContext} context
 * @returns {Promise<import('../contract.js').SyncResult>}
 */
export async function sync(context) {
  return syncFromUrls(env.calendarIcalUrls, context);
}

/** @type {import('../contract.js').Integration} */
export const googleCalendarIntegration = { name, kind: 'calendar', isConfigured, sync };

export default googleCalendarIntegration;
