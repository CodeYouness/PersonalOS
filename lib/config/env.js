/**
 * The only module allowed to read process.env.
 *
 * Two reasons this is worth a file. First, environment access is a boundary,
 * and boundaries are where validation belongs: a bad timezone should fail
 * here, loudly, not silently produce dates in the wrong day. Second, when the
 * time comes to add a variable, there is one place to look.
 *
 * Server only. Importing it from a client component is a bug, and the guard
 * below turns that bug into an error instead of a leaked key.
 */

import nextEnv from '@next/env';

import { setDefaultTimezone } from '../domain/dates.js';
import { readModelSettings, readOptional, readOptionalInteger, readIcalUrls, readOptionalHttpsUrl, readOptionalUrl, readTimezone, readVoiceSettings } from './variables.js';

if (typeof window !== 'undefined') {
  throw new Error(
    'lib/config/env.js was imported from the browser. Environment values are ' +
      'server-side only; move the import into a route handler or a server component.'
  );
}

// The .env files, read the way `next dev` reads them -- `.env.local` and the
// rest, a variable exported in the shell winning over them -- before anything
// below reads the environment (ADR 0085). Inside Next they are already loaded
// and this changes nothing; in a script it is what makes `DATA_DIR` in
// `.env.local` reach `data:import-statement` and the writer lock as it
// reaches the server, so data kept outside the repository is never split
// between two directories. Under vitest (NODE_ENV test) `.env.local` is not
// read: a test sets its own variables.
nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV !== 'production', { info: () => {}, error: console.error });

const DEFAULT_DATA_DIR = 'data';

/**
 * The data directory, `data` when unset. Unlike every other variable, an
 * empty value is refused rather than falling back: the fallback is the
 * user's own data, and an empty value is what a shell variable that matched
 * nothing produces -- a command meant for a sandbox would write the real file.
 *
 * @returns {string}
 */
function readDataDir() {
  const value = process.env.DATA_DIR;
  if (value === undefined) return DEFAULT_DATA_DIR;
  if (value.trim() === '') {
    throw new Error(
      'DATA_DIR is set but empty. Unset it to use the default "' + DEFAULT_DATA_DIR + '" directory, ' +
        'or give it the directory to use.'
    );
  }
  return value.trim();
}

/**
 * Which storage holds the data (ADR 0086): `json`, the default, or
 * `sqlite`. Anything else is refused: a typo must not start an empty store.
 *
 * @returns {'json' | 'sqlite'}
 */
function readStorage() {
  const value = (process.env.PERSONALOS_STORAGE ?? '').trim();
  if (value === '' || value === 'json') return 'json';
  if (value === 'sqlite') return 'sqlite';
  throw new Error('PERSONALOS_STORAGE must be "json" or "sqlite", received ' + JSON.stringify(value));
}

/**
 * Resolved environment, validated once at import time.
 */
export const env = Object.freeze({
  /** Absolute or relative directory holding seed.json and the working copy. */
  dataDir: readDataDir(),

  /** The storage the data lives in, in the data directory (ADR 0086). */
  storage: readStorage(),

  /** The zone that decides when "today" becomes "yesterday". */
  timezone: readTimezone(process.env),

  // anthropicApiKey -- absent on a fresh clone: the rule-based classifier
  // covers for it -- and the model for each call type, read as the sandbox
  // reads them for its banner (scripts/dev-sandbox.js).
  ...readModelSettings(process.env),

  /**
   * The iCal addresses of the calendars to sync (ADR 0097): a Google secret
   * address, an iCloud public one, as many as there are calendars. Each is a
   * password. Empty when unset.
   */
  calendarIcalUrls: Object.freeze(readIcalUrls(process.env, 'GOOGLE_CALENDAR_ICAL_URL')),

  /**
   * The bearer token a request forwarded by `tailscale serve` must carry
   * (ADR 0032). Null when unset: the gate then refuses every such request.
   * Server only, and never behind a NEXT_PUBLIC_ prefix.
   */
  phoneToken: readOptional(process.env, 'PERSONALOS_PHONE_TOKEN'),

  /**
   * True only in the process `npm run serve` started: it sets the variable
   * for the `next start` it spawns and nowhere else (ADR 0062). Development,
   * the sandbox and a script never set it, so the scheduler never runs
   * there. Vitest is excluded even if a stale value leaks in.
   */
  schedulerEnabled: process.env.PERSONALOS_SCHEDULER === '1' && process.env.VITEST === undefined,

  /**
   * The directory the nightly backup writes its dated folders to (#288).
   * Null when unset: the backup is then a skipped run. Server only.
   */
  backupDir: readOptional(process.env, 'PERSONALOS_BACKUP_DIR'),

  /**
   * The key the nightly backup seals its copies with (ADR 0109). Null when
   * unset: the copies are then in the clear, which is right only for a disk
   * that is yours. A password: server only, never logged, and the one thing
   * a backup cannot be read without -- keep a copy of it off this Mac.
   */
  backupKey: readOptional(process.env, 'PERSONALOS_BACKUP_KEY'),

  /**
   * The Telegram bot's token and the one chat it listens to (ADR 0064).
   * Either unset means the channel is off and nothing is asked of Telegram.
   * Server only; the token is a password and the chat id says who I am.
   */
  telegramBotToken: readOptional(process.env, 'TELEGRAM_BOT_TOKEN'),
  telegramChatId: readOptionalInteger(process.env, 'TELEGRAM_CHAT_ID'),

  /**
   * The address the app is reached at from the phone, put under the evening
   * reminder as a link (ADR 0068). Null when unset: the reminder then has no
   * link. Server only; on a private network it names my machine.
   */
  baseUrl: readOptionalUrl(process.env, 'PERSONALOS_BASE_URL'),

  /**
   * Where the check-in form's page is (ADR 0111): `telegram-form/`, served
   * as static files over https, which Telegram requires. Null when unset: the
   * check-in in the chat is then answered step by step.
   */
  telegramFormUrl: readOptionalHttpsUrl(process.env, 'TELEGRAM_FORM_URL'),

  /**
   * How a voice note is transcribed on this machine (ADR 0093). Its model
   * file unset means voice is off: a note is kept, and filed once it is set.
   */
  voice: readVoiceSettings(process.env),

  /** Path to the spreadsheet export the finance card reads. */
  financeFilePath: readOptional(process.env, 'FINANCE_FILE_PATH'),
});

// lib/domain/dates.js cannot import this module (it must stay safe to import
// from a client component), so it receives the resolved timezone this way.
setDefaultTimezone(env.timezone);

/**
 * True when the model can actually be called. Callers use this to choose the
 * model path or the rule-based fallback -- never to fail a capture.
 *
 * @returns {boolean}
 */
export function hasModelAccess() {
  return env.anthropicApiKey !== null;
}
