/**
 * The Scalable sync's Wealth part (ADR 0099), driven through `syncScalable`
 * with the fake `sc` and the real store on a throwaway DATA_DIR. Every value
 * is invented.
 */

import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeSc } from './scalable-fake.js';

/** @type {string} */
let sandbox;
/** @type {typeof import('@/lib/store.js')} */
let store;
/** @type {typeof import('@/lib/integrations/scalable/sync.js')} */
let sync;

beforeAll(async () => {
  sandbox = await mkdtemp(path.join(tmpdir(), 'personalos-scalable-wealth-'));
  await cp('data/seed.json', path.join(sandbox, 'seed.json'));
  process.env.DATA_DIR = sandbox;
  store = await import('@/lib/store.js');
  const dates = await import('@/lib/domain/dates.js');
  dates.setDefaultTimezone('Europe/Rome');
  sync = await import('@/lib/integrations/scalable/sync.js');
});

beforeEach(async () => {
  await store.resetToSeed();
  await store.removeDemoFinance();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-05-04T10:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

const PORTFOLIO = { portfolio_id: 'wp-0001', display_name: 'Pension', name: 'Pension', cancelled: false, invested: true };

/** @param {Record<string, unknown>} [extra] */
const overview = (extra = {}) => ({
  valuation_status: 'available', valuation: '12345.675', absolute_return: '345.10',
  simple_rate_of_return: '0.0301', time_weighted_return: '0.05', as_of: '2026-05-04T09:00:00', ...extra,
});

/** @param {import('./scalable-fake.js').Scenario} scenario @param {{ dryRun?: boolean }} [options] */
const runSync = (scenario, options = {}) => sync.syncScalable({ run: fakeSc(scenario).run, store, dryRun: options.dryRun ?? false });

/** @param {string} [id] */
const wealthAccount = async (id = 'wp-0001') => (await store.getAccounts()).find((a) => a.origin?.source === 'scalable' && a.origin.externalId === id);

describe('the Scalable Wealth portfolios', () => {
  it('creates one investment account per portfolio, valued by its balance, with today\'s valuation', async () => {
    const result = await runSync({ wealthPortfolios: [PORTFOLIO], wealthOverviews: { 'wp-0001': overview() } });

    const account = await wealthAccount();
    expect(account).toMatchObject({ name: 'Scalable Wealth: Pension', kind: 'investment', valuation: 'balance', currency: 'EUR', source: 'integration' });
    expect(await store.getObservations({ accountId: account?.id })).toEqual([
      expect.objectContaining({ kind: 'balance', amount: 1234568, date: '2026-05-04', currency: 'EUR' }),
    ]);
    expect(result.writtenByKind).toMatchObject({ accounts: 2, observations: 2 }); // the broker's cash and the portfolio
    expect(result.report.join('\n')).toMatch(/time-weighted \+5\.00%/);
  });

  it('writes nothing on a second run the same day, and corrects a moved figure in place', async () => {
    const scenario = { wealthPortfolios: [PORTFOLIO], wealthOverviews: { 'wp-0001': overview() } };
    await runSync(scenario);
    expect((await runSync(scenario)).written).toBe(0);

    await runSync({ ...scenario, wealthOverviews: { 'wp-0001': overview({ valuation: '100' }) } });
    expect(await store.getObservations({ accountId: (await wealthAccount())?.id })).toEqual([expect.objectContaining({ amount: 10000 })]);
  });

  it('keeps the history day by day', async () => {
    await runSync({ wealthPortfolios: [PORTFOLIO], wealthOverviews: { 'wp-0001': overview({ valuation: '100' }) } });
    vi.setSystemTime(new Date('2026-05-05T10:00:00Z'));
    await runSync({ wealthPortfolios: [PORTFOLIO], wealthOverviews: { 'wp-0001': overview({ valuation: '101.5' }) } });

    const rows = await store.getObservations({ accountId: (await wealthAccount())?.id });
    expect(rows.map((r) => [r.date, r.amount]).sort()).toEqual([['2026-05-04', 10000], ['2026-05-05', 10150]]);
  });

  it('records an unavailable valuation as nothing, with a warning, never as zero', async () => {
    const result = await runSync({ wealthPortfolios: [PORTFOLIO], wealthOverviews: { 'wp-0001': overview({ valuation_status: 'unavailable', valuation: null }) } });
    expect(await wealthAccount()).toBeUndefined();
    expect(result.warnings.join('\n')).toMatch(/no valuation/);
  });

  it('records a genuine zero as zero', async () => {
    await runSync({ wealthPortfolios: [PORTFOLIO], wealthOverviews: { 'wp-0001': overview({ valuation: '0' }) } });
    expect(await store.getObservations({ accountId: (await wealthAccount())?.id })).toEqual([expect.objectContaining({ amount: 0 })]);
  });

  it('does not read a cancelled portfolio', async () => {
    const fake = fakeSc({ wealthPortfolios: [{ ...PORTFOLIO, cancelled: true }] });
    await sync.syncScalable({ run: fake.run, store });
    expect(fake.calls.some((c) => c[0] === 'wealth' && c[1] === 'overview')).toBe(false);
    expect(await wealthAccount()).toBeUndefined();
  });

  it('names an unnamed portfolio "Scalable Wealth"', async () => {
    await runSync({ wealthPortfolios: [{ ...PORTFOLIO, display_name: 'wp-0001' }], wealthOverviews: { 'wp-0001': overview() } });
    expect((await wealthAccount())?.name).toBe('Scalable Wealth');
  });

  it('warns and syncs the rest when the installed sc cannot read Wealth', async () => {
    const fake = fakeSc({ capabilities: ['broker.holdings'], cashBalance: 5 });
    const result = await sync.syncScalable({ run: fake.run, store });
    expect(result.warnings.join('\n')).toMatch(/update it to v1\.4\.0/);
    expect(fake.calls.some((c) => c[0] === 'wealth')).toBe(false);
    expect((await store.getAccounts()).some((a) => a.name === 'Scalable cash')).toBe(true);
  });

  it('treats an sc with no `capabilities` command as one that cannot read Wealth', async () => {
    const fake = fakeSc({ cashBalance: 5 });
    const run = async (/** @type {string[]} */ args) => {
      if (args[0] === 'capabilities') throw new Error('`sc capabilities` did not print JSON');
      return fake.run(args);
    };
    const result = await sync.syncScalable({ run, store });
    expect(result.warnings.join('\n')).toMatch(/cannot read them/);
  });

  it('writes nothing on a dry run and says what it would do', async () => {
    const result = await runSync({ wealthPortfolios: [PORTFOLIO], wealthOverviews: { 'wp-0001': overview() } }, { dryRun: true });
    expect(await wealthAccount()).toBeUndefined();
    expect(result.report.join('\n')).toMatch(/create Wealth account "Scalable Wealth: Pension"/);
  });

  it('refuses a hand-typed balance on the synced account afterwards', async () => {
    await runSync({ wealthPortfolios: [PORTFOLIO], wealthOverviews: { 'wp-0001': overview() } });
    const account = await wealthAccount();
    await expect(store.recordObservation({ accountId: account?.id, amount: 1, date: '2026-05-04' })).rejects.toThrow(/scalable/);
  });
});
