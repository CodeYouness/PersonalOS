/**
 * POST /api/coach/reading (ADR 0091): the strong model reads a week on your
 * command. The SDK is mocked and a key set before anything is imported.
 * Nothing is stored but the run.
 */

import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mockCreate = vi.fn();

vi.mock('@anthropic-ai/sdk', () => ({
  default: vi.fn().mockImplementation(function MockAnthropic() {
    return { messages: { create: mockCreate } };
  }),
}));

/** @type {string} */
let sandbox;
/** @type {typeof import('@/app/api/coach/reading/route.js')} */
let route;
/** @type {typeof import('@/app/api/insights/route.js')} */
let insightsRoute;
/** @type {typeof import('@/lib/store.js')} */
let store;
/** @type {typeof import('@/lib/domain/dates.js')} */
let dates;

beforeAll(async () => {
  sandbox = await mkdtemp(path.join(tmpdir(), 'personalos-coach-'));
  await cp('data/seed.json', path.join(sandbox, 'seed.json'));
  process.env.DATA_DIR = sandbox;
  process.env.ANTHROPIC_API_KEY = 'test-key';
  process.env.ANTHROPIC_MODEL_COACH = 'claude-test-coach';
  route = await import('@/app/api/coach/reading/route.js');
  insightsRoute = await import('@/app/api/insights/route.js');
  store = await import('@/lib/store.js');
  dates = await import('@/lib/domain/dates.js');
});

afterAll(async () => {
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_MODEL_COACH;
  await rm(sandbox, { recursive: true, force: true });
});

beforeEach(async () => {
  await store.resetToSeed();
  mockCreate.mockReset();
});

/** @param {unknown} body */
const read = (body) =>
  route.POST(new Request('http://localhost/api/coach/reading', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));

const lastMonday = () => dates.shiftDayKey(dates.weekDayKeys(dates.today())[0], -7);

describe('POST /api/coach/reading', () => {
  it('refuses a day that is not a Monday, and a week not started', async () => {
    expect((await read({ week: '2026-11-24' })).status).toBe(400);
    expect((await read({ week: dates.shiftDayKey(dates.weekDayKeys(dates.today())[0], 7) })).status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('asks the coach model, answers with the checked items, and records the run', async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: 'tool_use', input: { items: [{ kind: 'observation', text: 'Settimana tranquilla.', cites: [] }] } }],
      stop_reason: 'tool_use',
      usage: { input_tokens: 1200, output_tokens: 80 },
    });
    const response = await read({ week: lastMonday() });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ outcome: 'reading', items: [], dropped: 1 });
    expect(mockCreate.mock.calls[0][0].model).toBe('claude-test-coach');
    const [run] = await store.getRuns({ schedule: 'weekly-reading' });
    expect(run).toMatchObject({ schedule: 'weekly-reading', startedBy: 'user', engine: 'strong-model', outcome: 'ok', model: 'claude-test-coach', inputTokens: 1200 });
  });

  it('answers 502 when the model fails or is cut off, and records a failed run', async () => {
    mockCreate.mockRejectedValueOnce(new Error('overloaded'));
    expect((await read({ week: lastMonday() })).status).toBe(502);
    mockCreate.mockResolvedValueOnce({ content: [{ type: 'tool_use', input: { items: [] } }], stop_reason: 'max_tokens' });
    expect((await read({ week: lastMonday() })).status).toBe(502);
    expect((await store.getRuns({ schedule: 'weekly-reading' })).map((run) => run.outcome)).toEqual(['failed', 'failed']);
  });

  it('tells the model what was already said about the week', async () => {
    await insightsRoute.POST(
      new Request('http://localhost/api/insights', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ week: lastMonday(), kind: 'observation', text: 'Detto e scartato.', cites: ['figure:mood-avg:week'], status: 'discarded' }),
      })
    );
    mockCreate.mockResolvedValueOnce({ content: [{ type: 'tool_use', input: { items: [] } }], stop_reason: 'tool_use' });
    await read({ week: lastMonday() });
    expect(mockCreate.mock.calls[0][0].system).toContain('- Detto e scartato.');
  });
});
