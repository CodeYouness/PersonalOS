/**
 * lib/config/variables.js -- reading a given set of variables, with no side
 * effects, so the sandbox can say whether `next dev` will call the model
 * before starting it (retro of #158: a key in the shell reached the sandbox
 * with none in .env.local).
 */

import { describe, expect, it } from 'vitest';

import { readIcalUrls, readModelSettings, readOptionalHttpsUrl, readOptionalInteger, readOptionalUrl, readTimezone } from '@/lib/config/variables.js';
import { defaultModels, defaultTimezone } from '@/personalos.config.js';

describe('readModelSettings', () => {
  it('reads the key and a model per call type, trimmed', () => {
    expect(
      readModelSettings({
        ANTHROPIC_API_KEY: ' sk-test ',
        ANTHROPIC_MODEL_CLASSIFY: ' claude-test-classify ',
        ANTHROPIC_MODEL_EXTRACT: ' claude-test-extract ',
        ANTHROPIC_MODEL_ANSWER: ' claude-test-answer ',
        ANTHROPIC_MODEL_CHECKIN: ' claude-test-checkin ',
        ANTHROPIC_MODEL_CATEGORISE: ' claude-test-categorise ',
        ANTHROPIC_MODEL_COACH: ' claude-test-coach ',
      })
    ).toEqual({
      anthropicApiKey: 'sk-test',
      models: {
        classify: 'claude-test-classify',
        extract: 'claude-test-extract',
        answer: 'claude-test-answer',
        checkin: 'claude-test-checkin',
        categorise: 'claude-test-categorise',
        coach: 'claude-test-coach',
      },
    });
  });

  it('reads no key as null, an empty one too, and a missing or empty model as its default', () => {
    expect(readModelSettings({})).toEqual({ anthropicApiKey: null, models: defaultModels });
    expect(
      readModelSettings({ ANTHROPIC_API_KEY: '  ', ANTHROPIC_MODEL_CLASSIFY: '', ANTHROPIC_MODEL_ANSWER: ' ' })
    ).toEqual({ anthropicApiKey: null, models: defaultModels });
  });

  it('overrides one call type without moving the others', () => {
    expect(readModelSettings({ ANTHROPIC_MODEL_ANSWER: 'claude-test-answer' }).models).toEqual({
      ...defaultModels,
      answer: 'claude-test-answer',
    });
  });

  it('no longer reads ANTHROPIC_MODEL: one leftover line cannot undo the split (ADR 0030)', () => {
    expect(readModelSettings({ ANTHROPIC_MODEL: 'claude-test-1' }).models).toEqual(defaultModels);
  });
});

describe('defaultModels', () => {
  // Why Haiku 5.5 for the first three is in ADR 0030 (#198); the check-in
  // takes the classifier's small model (ADR 0037), and so does categorising
  // (ADR 0043).
  // The coach's weekly reading runs on Sonnet 5.5, on your command only:
  // its eval kept every rule there and not on Haiku (ADR 0091).
  it('names a model for every call type, all on Haiku 5.5 (#198) but the coach', () => {
    expect(defaultModels).toEqual({
      classify: 'claude-haiku-5-5',
      extract: 'claude-haiku-5-5',
      answer: 'claude-haiku-5-5',
      checkin: 'claude-haiku-5-5',
      categorise: 'claude-haiku-5-5',
      coach: 'claude-sonnet-5-5',
    });
  });
});

describe('readTimezone', () => {
  it('reads the zone, trimmed, and no zone as the default', () => {
    expect(readTimezone({ USER_TIMEZONE: ' America/New_York ' })).toBe('America/New_York');
    expect(readTimezone({})).toBe(defaultTimezone);
  });

  it('refuses a zone the platform cannot resolve, by name', () => {
    expect(() => readTimezone({ USER_TIMEZONE: 'Mars/Olympus' })).toThrow(/USER_TIMEZONE is not a valid IANA timezone/);
  });
});

describe('readOptionalInteger', () => {
  it('reads a whole number, trimmed, and null when unset or empty', () => {
    expect(readOptionalInteger({ TELEGRAM_CHAT_ID: ' 1001 ' }, 'TELEGRAM_CHAT_ID')).toBe(1001);
    expect(readOptionalInteger({ TELEGRAM_CHAT_ID: '-500' }, 'TELEGRAM_CHAT_ID')).toBe(-500);
    expect(readOptionalInteger({}, 'TELEGRAM_CHAT_ID')).toBeNull();
    expect(readOptionalInteger({ TELEGRAM_CHAT_ID: '  ' }, 'TELEGRAM_CHAT_ID')).toBeNull();
  });

  it('refuses anything else by the name of the variable, never by its value', () => {
    for (const value of ['abc', '10.5', '1e3', '@someone', '99999999999999999999']) {
      /** @type {any} */
      let thrown;
      try { readOptionalInteger({ TELEGRAM_CHAT_ID: value }, 'TELEGRAM_CHAT_ID'); } catch (error) { thrown = error; }
      expect(thrown?.message).toBe('TELEGRAM_CHAT_ID is set but is not a whole number.');
    }
  });
});

describe('readOptionalUrl', () => {
  it('reads an http or https address without its trailing slash, and null when unset', () => {
    expect(readOptionalUrl({ PERSONALOS_BASE_URL: ' https://personalos.example/ ' }, 'PERSONALOS_BASE_URL')).toBe('https://personalos.example');
    expect(readOptionalUrl({ PERSONALOS_BASE_URL: 'http://127.0.0.1:3000' }, 'PERSONALOS_BASE_URL')).toBe('http://127.0.0.1:3000');
    expect(readOptionalUrl({}, 'PERSONALOS_BASE_URL')).toBeNull();
  });

  it('refuses anything else by the name of the variable', () => {
    for (const value of ['personalos.example', 'ftp://personalos.example', 'javascript:alert(1)', 'https://']) {
      expect(() => readOptionalUrl({ PERSONALOS_BASE_URL: value }, 'PERSONALOS_BASE_URL')).toThrow('PERSONALOS_BASE_URL is set but is not an http or https address.');
    }
  });
});

describe('readIcalUrls', () => {
  it('is an empty list when unset or blank', () => {
    expect(readIcalUrls({}, 'GOOGLE_CALENDAR_ICAL_URL')).toEqual([]);
    expect(readIcalUrls({ GOOGLE_CALENDAR_ICAL_URL: '  ' }, 'GOOGLE_CALENDAR_ICAL_URL')).toEqual([]);
  });

  it('reads one address, and several separated by spaces, commas or new lines', () => {
    expect(readIcalUrls({ X: ' https://a.example/one.ics ' }, 'X')).toEqual(['https://a.example/one.ics']);
    expect(readIcalUrls({ X: 'https://a.example/1.ics, https://b.example/2.ics\nhttps://c.example/3.ics' }, 'X')).toEqual([
      'https://a.example/1.ics',
      'https://b.example/2.ics',
      'https://c.example/3.ics',
    ]);
  });

  it('reads a webcal address, what iCloud hands out, as https', () => {
    expect(readIcalUrls({ X: 'webcal://calendar.example/published/2/abc' }, 'X')).toEqual([
      'https://calendar.example/published/2/abc',
    ]);
  });

  it('refuses an address that is not one by its position, never echoing the value', () => {
    expect(() => readIcalUrls({ X: 'https://a.example/1.ics secret-token' }, 'X')).toThrow(
      'X: address 2 of 2 is not an http, https or webcal address.'
    );
    try {
      readIcalUrls({ X: 'secret-token' }, 'X');
    } catch (error) {
      expect(String(error)).not.toContain('secret-token');
    }
  });
});

describe('readOptionalHttpsUrl', () => {
  it('takes https only, which Telegram requires of a form', () => {
    expect(readOptionalHttpsUrl({ TELEGRAM_FORM_URL: 'https://example.org/form/' }, 'TELEGRAM_FORM_URL')).toBe('https://example.org/form');
    expect(readOptionalHttpsUrl({}, 'TELEGRAM_FORM_URL')).toBeNull();
    expect(() => readOptionalHttpsUrl({ TELEGRAM_FORM_URL: 'http://example.org' }, 'TELEGRAM_FORM_URL')).toThrow('TELEGRAM_FORM_URL is set but is not an https address.');
  });
});
