/**
 * How a set of environment variables is read: trimmed, an empty value
 * counted as unset. It reads only the set it is given and runs nothing on
 * import -- lib/config/env.js hands it this process's own and validates the
 * result; scripts/dev-sandbox.js hands it the variables `next dev` will
 * see, without starting that validation in the parent process.
 */

import { defaultModels, defaultTimezone } from '../../personalos.config.js';

/** @typedef {Record<string, string | undefined>} Variables */

/**
 * The model each call type runs on (ADR 0030).
 *
 * @typedef {{ classify: string, extract: string, answer: string, checkin: string, categorise: string, coach: string }} Models
 */

/**
 * @param {Variables} variables
 * @param {string} name
 * @param {string} fallback
 * @returns {string}
 */
export function readString(variables, name, fallback) {
  const value = variables[name];
  return value === undefined || value.trim() === '' ? fallback : value.trim();
}

/**
 * @param {Variables} variables
 * @param {string} name
 * @returns {string | null}
 */
export function readOptional(variables, name) {
  const value = variables[name];
  return value === undefined || value.trim() === '' ? null : value.trim();
}

/**
 * A whole number, or null when unset. Anything else is refused by name and
 * without the value: a mistyped id must not start a channel that listens to
 * nobody, and what was typed may be a secret pasted on the wrong line.
 *
 * @param {Variables} variables
 * @param {string} name
 * @returns {number | null}
 */
export function readOptionalInteger(variables, name) {
  const value = readOptional(variables, name);
  if (value === null) return null;
  if (!/^-?\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new Error(name + ' is set but is not a whole number.');
  }
  return Number(value);
}

/**
 * An http or https address without its trailing slash, or null when unset.
 * Anything else is refused by name: the value goes into a message as a link.
 *
 * @param {Variables} variables
 * @param {string} name
 * @returns {string | null}
 */
export function readOptionalUrl(variables, name) {
  const value = readOptional(variables, name);
  if (value === null) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    url = null;
  }
  if (url === null || !['http:', 'https:'].includes(url.protocol) || url.hostname === '') {
    throw new Error(name + ' is set but is not an http or https address.');
  }
  return value.replace(/\/+$/, '');
}

/**
 * An https address without its trailing slash, or null when unset.
 *
 * @param {Variables} variables
 * @param {string} name
 * @returns {string | null}
 */
export function readOptionalHttpsUrl(variables, name) {
  const value = readOptionalUrl(variables, name);
  if (value !== null && new URL(value).protocol !== 'https:') throw new Error(name + ' is set but is not an https address.');
  return value;
}

/**
 * One or more calendar feed addresses (ADR 0097), separated by spaces,
 * commas or new lines; an empty list when unset. A `webcal://` address --
 * what iCloud hands out for a public calendar -- is read as `https://`, the
 * same feed over the same host. Anything that is not an http or https
 * address is refused by its position and never by its value: these
 * addresses are passwords, and an error message ends up in a log.
 *
 * @param {Variables} variables
 * @param {string} name
 * @returns {string[]}
 */
export function readIcalUrls(variables, name) {
  const value = readOptional(variables, name);
  if (value === null) return [];
  const parts = value.split(/[\s,]+/).filter((part) => part !== '');
  return parts.map((part, index) => {
    const address = part.replace(/^webcal:\/\//i, 'https://');
    let url;
    try {
      url = new URL(address);
    } catch {
      url = null;
    }
    if (url === null || !['http:', 'https:'].includes(url.protocol) || url.hostname === '') {
      throw new Error(name + ': address ' + (index + 1) + ' of ' + parts.length + ' is not an http, https or webcal address.');
    }
    return address;
  });
}

/**
 * Which model each call type runs on, and the key to call it with. No key
 * means no model: the rule-based classifier covers for it. There is no
 * variable for all of them at once -- ANTHROPIC_MODEL is not read, so one
 * leftover line cannot undo the split (ADR 0030).
 *
 * @param {Variables} variables
 * @returns {{ anthropicApiKey: string | null, models: Models }}
 */
export function readModelSettings(variables) {
  return {
    anthropicApiKey: readOptional(variables, 'ANTHROPIC_API_KEY'),
    // Model names change, so these are variables and not constants in code.
    models: {
      classify: readString(variables, 'ANTHROPIC_MODEL_CLASSIFY', defaultModels.classify),
      extract: readString(variables, 'ANTHROPIC_MODEL_EXTRACT', defaultModels.extract),
      answer: readString(variables, 'ANTHROPIC_MODEL_ANSWER', defaultModels.answer),
      checkin: readString(variables, 'ANTHROPIC_MODEL_CHECKIN', defaultModels.checkin),
      categorise: readString(variables, 'ANTHROPIC_MODEL_CATEGORISE', defaultModels.categorise),
      coach: readString(variables, 'ANTHROPIC_MODEL_COACH', defaultModels.coach),
    },
  };
}

/**
 * How a voice note is transcribed on this machine (ADR 0093): the
 * whisper.cpp program, the model file it loads, ffmpeg to convert what was
 * recorded into what it reads, and the language spoken. No model file means
 * no transcription: a voice note is then kept and not filed, never sent
 * anywhere else to be read.
 *
 * @param {Variables} variables
 * @returns {VoiceSettings}
 */
export function readVoiceSettings(variables) {
  const language = readString(variables, 'WHISPER_LANGUAGE', 'auto');
  // Passed to the program as an argument: a language code, or `auto`.
  if (!/^(auto|[a-z]{2,3})$/.test(language)) {
    throw new Error('WHISPER_LANGUAGE must be "auto" or a language code such as "it", received ' + JSON.stringify(language));
  }
  return {
    whisperModel: readOptional(variables, 'WHISPER_MODEL'),
    whisperCli: readString(variables, 'WHISPER_CLI', 'whisper-cli'),
    ffmpeg: readString(variables, 'FFMPEG', 'ffmpeg'),
    language,
  };
}

/**
 * @typedef {object} VoiceSettings
 * @property {string | null} whisperModel the model file, null when voice is off
 * @property {string} whisperCli the whisper.cpp program, a name on PATH or a path
 * @property {string} ffmpeg the ffmpeg program, a name on PATH or a path
 * @property {string} language `auto`, or the code of the language spoken
 */

/**
 * The zone that decides when "today" becomes "yesterday", validated: read the
 * same way by lib/config/env.js and by the sandbox, which moves the demo
 * history to end on the server's yesterday.
 *
 * @param {Variables} variables
 * @returns {string}
 */
export function readTimezone(variables) {
  return assertTimezone(readString(variables, 'USER_TIMEZONE', defaultTimezone));
}

/**
 * Rejects a timezone the platform cannot resolve. Without this check an
 * unknown zone falls back to the server's own -- which on a serverless host
 * is UTC, and that is exactly the failure this project must not have.
 *
 * @param {string} timezone
 * @returns {string}
 */
function assertTimezone(timezone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(new Date());
    return timezone;
  } catch {
    throw new Error(
      'USER_TIMEZONE is not a valid IANA timezone: ' +
        JSON.stringify(timezone) +
        '. Use something like "Europe/Rome".'
    );
  }
}
