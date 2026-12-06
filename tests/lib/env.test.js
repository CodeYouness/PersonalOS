/**
 * lib/config/env.js -- the environment, validated once when the module loads.
 * Each case stubs the variables, then imports the module fresh, so what is
 * tested is what every caller meets on import.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { defaultModels, defaultTimezone } from '@/personalos.config.js';

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('DATA_DIR', () => {
  // An empty value once came from a shell variable that matched nothing, and
  // a data script meant for a sandbox wrote to the real file (#152).
  it('refuses a value that is set but empty', async () => {
    vi.stubEnv('DATA_DIR', '');

    await expect(import('@/lib/config/env.js')).rejects.toThrow(/DATA_DIR.*Unset it to use the default "data"/);
  });

  it('refuses a value of only spaces the same way', async () => {
    vi.stubEnv('DATA_DIR', '   ');

    await expect(import('@/lib/config/env.js')).rejects.toThrow(/DATA_DIR.*Unset it to use the default "data"/);
  });

  it('means the data directory when unset', async () => {
    vi.stubEnv('DATA_DIR', undefined);

    const { env } = await import('@/lib/config/env.js');

    expect(env.dataDir).toBe('data');
  });

  it('is used as given when it names a directory', async () => {
    vi.stubEnv('DATA_DIR', '/tmp/personalos-sandbox-x');

    const { env } = await import('@/lib/config/env.js');

    expect(env.dataDir).toBe('/tmp/personalos-sandbox-x');
  });
});

describe('the other variables', () => {
  it('still fall back to their defaults when empty', async () => {
    vi.stubEnv('DATA_DIR', '/tmp/personalos-sandbox-x');
    vi.stubEnv('ANTHROPIC_MODEL_CLASSIFY', '');
    vi.stubEnv('ANTHROPIC_MODEL_EXTRACT', '');
    vi.stubEnv('ANTHROPIC_MODEL_ANSWER', '');
    vi.stubEnv('ANTHROPIC_MODEL_CHECKIN', '');
    vi.stubEnv('ANTHROPIC_MODEL_CATEGORISE', '');
    vi.stubEnv('USER_TIMEZONE', '');

    const { env } = await import('@/lib/config/env.js');

    expect(env.models).toEqual(defaultModels);
    expect(env.timezone).toBe(defaultTimezone);
  });

  it('give each call type the model its own variable names', async () => {
    vi.stubEnv('DATA_DIR', '/tmp/personalos-sandbox-x');
    vi.stubEnv('ANTHROPIC_MODEL', 'claude-test-ignored');
    vi.stubEnv('ANTHROPIC_MODEL_CLASSIFY', 'claude-test-classify');
    vi.stubEnv('ANTHROPIC_MODEL_EXTRACT', '');
    vi.stubEnv('ANTHROPIC_MODEL_ANSWER', 'claude-test-answer');
    vi.stubEnv('ANTHROPIC_MODEL_CHECKIN', 'claude-test-checkin');
    vi.stubEnv('ANTHROPIC_MODEL_CATEGORISE', '');

    const { env } = await import('@/lib/config/env.js');

    expect(env.models).toEqual({
      classify: 'claude-test-classify',
      extract: defaultModels.extract,
      answer: 'claude-test-answer',
      checkin: 'claude-test-checkin',
      categorise: defaultModels.categorise,
      coach: defaultModels.coach,
    });
  });
});

describe('PERSONALOS_PHONE_TOKEN', () => {
  it('is read trimmed, and absent when unset or empty', async () => {
    vi.stubEnv('DATA_DIR', '/tmp/personalos-sandbox-x');
    vi.stubEnv('PERSONALOS_PHONE_TOKEN', '  abc  ');
    expect((await import('@/lib/config/env.js')).env.phoneToken).toBe('abc');

    vi.resetModules();
    vi.stubEnv('PERSONALOS_PHONE_TOKEN', '  ');
    expect((await import('@/lib/config/env.js')).env.phoneToken).toBeNull();
  });
});
