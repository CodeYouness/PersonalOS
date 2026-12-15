/**
 * The Wealth part of the Scalable sync (ADR 0099): each managed Wealth
 * portfolio is one `investment` account valued by its balance, found by
 * origin { source: 'scalable', externalId: <wealth portfolio id> } and never
 * adopted. Each run records the portfolio's valuation from `sc wealth
 * overview` as that day's balance -- one per day, as for the broker's cash.
 *
 * `sc wealth` came with `sc` v1.4.0. An older `sc` does not list it in
 * `sc capabilities`: the part then warns and reads nothing, and the rest of
 * the sync runs as before. A cancelled portfolio is not read. A portfolio
 * whose valuation is unavailable (`valuation_status: unavailable`) is warned
 * about and keeps its last balance: unknown is not zero.
 *
 * The returns `sc` reports (absolute, simple, time-weighted) go in the run's
 * report and are not stored: an account has no field for them, and a
 * balance history already says how the value moved (ADR 0099).
 */

import { ORIGIN_SOURCES } from '../../../personalos.config.js';
import { syncedOrigin } from '../../domain/origin.js';
import { today } from '../../domain/dates.js';
import { callSc, fetchCapabilities } from './client.js';
import { BASE_CURRENCY, decimalToCents } from './map.js';

/** The `sc` version that first reads Wealth portfolios. */
export const WEALTH_SC_VERSION = 'v1.4.0';

/**
 * @typedef {object} WealthState
 * @property {string} portfolioId
 * @property {string} name the account's name, made from the portfolio's
 * @property {number} amount cents
 * @property {string} day
 * @property {string} returns the report's words for what `sc` says it earned
 * @property {string | null} accountId null when the run would create it
 * @property {boolean} unchanged today's balance is already the same
 */

/** @type {WeakMap<import('./sync.js').SyncContext, WealthState[]>} */
const states = new WeakMap();

/**
 * @param {string} displayName the portfolio's name in Scalable
 * @param {string} portfolioId
 * @returns {string}
 */
export function wealthAccountName(displayName, portfolioId) {
  const name = displayName.trim();
  return name === '' || name === portfolioId ? 'Scalable Wealth' : 'Scalable Wealth: ' + name;
}

/**
 * A rate as `sc` prints it (a decimal string fraction, "0.05") as a percent
 * for the report, or null when `sc` gave none.
 *
 * @param {unknown} rate
 * @returns {string | null}
 */
function percent(rate) {
  if (typeof rate !== 'string' || !/^-?\d+(\.\d+)?$/.test(rate)) return null;
  const value = Number(rate) * 100;
  return (value > 0 ? '+' : '') + value.toFixed(2) + '%';
}

/**
 * @param {Record<string, any>} overview `sc wealth overview` data
 * @returns {string}
 */
function returnsOf(overview) {
  const parts = [];
  if (typeof overview.absolute_return === 'string') parts.push('return ' + decimalToCents(overview.absolute_return) + ' cents');
  const twr = percent(overview.time_weighted_return);
  if (twr !== null) parts.push('time-weighted ' + twr);
  const simple = percent(overview.simple_rate_of_return);
  if (simple !== null) parts.push('simple ' + simple);
  return parts.length === 0 ? 'no return reported' : parts.join(', ');
}

/** @type {import('./sync.js').SyncPart} */
export const wealthPart = {
  name: 'wealth',

  async fetch(ctx) {
    /** @type {WealthState[]} */
    const found = [];
    states.set(ctx, found);
    const capabilities = await fetchCapabilities(ctx.run);
    if (!capabilities.has('wealth.portfolios') || !capabilities.has('wealth.overview')) {
      ctx.warnings.push('Wealth portfolios are not synced: this `sc` cannot read them; update it to ' + WEALTH_SC_VERSION + ' or later');
      return;
    }
    const listed = await callSc(ctx.run, ['wealth', 'portfolios']);
    if (!Array.isArray(listed.portfolios)) throw new Error('sc wealth portfolios answered without a list of portfolios');
    const day = today();
    for (const portfolio of listed.portfolios) {
      const portfolioId = portfolio?.portfolio_id;
      if (typeof portfolioId !== 'string' || portfolioId === '') throw new Error('sc wealth portfolios listed a portfolio without an id');
      if (portfolio.cancelled === true) continue;
      const displayName = typeof portfolio.display_name === 'string' ? portfolio.display_name : portfolioId;
      const name = wealthAccountName(displayName, portfolioId);
      const overview = await callSc(ctx.run, ['wealth', 'overview', '--portfolio-id', portfolioId]);
      if (overview.valuation_status !== 'available' || overview.valuation === null || overview.valuation === undefined) {
        ctx.warnings.push('"' + name + '" (' + portfolioId + ') has no valuation right now: its balance was not recorded today');
        continue;
      }
      if (overview.currency !== undefined && overview.currency !== BASE_CURRENCY) {
        ctx.warnings.push('"' + name + '" (' + portfolioId + ') is valued in ' + overview.currency + ', not ' + BASE_CURRENCY + ': skipped');
        continue;
      }
      found.push({ portfolioId, name, amount: decimalToCents(overview.valuation), day, returns: returnsOf(overview), accountId: null, unchanged: false });
    }
  },

  async plan(ctx) {
    const found = states.get(ctx) ?? [];
    if (found.length === 0) return;
    const accounts = await ctx.store.getAccounts();
    for (const state of found) {
      const account = accounts.find(
        (a) => a.origin?.source === ORIGIN_SOURCES.scalable && a.origin.externalId === state.portfolioId && a.kind === 'investment' && a.valuation === 'balance'
      );
      state.accountId = account?.id ?? null;
      if (account === undefined) {
        ctx.createsAccounts += 1;
        ctx.report.push('create Wealth account "' + state.name + '" (' + state.portfolioId + '): balance ' + state.amount + ' cents on ' + state.day + '; ' + state.returns);
        continue;
      }
      const todays = (await ctx.store.getObservations({ accountId: account.id })).find((o) => o.kind === 'balance' && o.date === state.day);
      state.unchanged = todays !== undefined && todays.amount === state.amount;
      ctx.report.push(
        '"' + account.name + '": ' + (state.unchanged ? 'balance already recorded for ' + state.day : 'balance ' + state.amount + ' cents on ' + state.day) + '; ' + state.returns
      );
    }
  },

  async apply(ctx) {
    let accounts = 0;
    let observations = 0;
    for (const state of states.get(ctx) ?? []) {
      let accountId = state.accountId;
      if (accountId === null) {
        const account = await ctx.store.createAccount({
          name: state.name,
          kind: 'investment',
          valuation: 'balance',
          currency: BASE_CURRENCY,
          source: 'integration',
          origin: syncedOrigin(ORIGIN_SOURCES.scalable, state.portfolioId),
        });
        accountId = account.id;
        accounts += 1;
      } else if (state.unchanged) {
        continue;
      }
      await ctx.store.upsertSyncedBalance({ accountId, date: state.day, amount: state.amount, currency: BASE_CURRENCY });
      observations += 1;
    }
    return { accounts, observations };
  },
};
