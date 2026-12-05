'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';

import { accountUrl, financesHref, KIND_LABELS } from '@/components/finance.js';
import FinanceBalances from '@/components/FinanceBalances.js';
import FinanceHoldings from '@/components/FinanceHoldings.js';
import { shortDate } from '@/components/format.js';
import { messageOf, request } from '@/components/request.js';
import { isSyncedAccount } from '@/lib/domain/origin.js';
import { ACCOUNT_KINDS, ACCOUNT_VALUATIONS, TAX_CLASSES, limits } from '@/personalos.config.js';

/** @typedef {import('@/lib/domain/types.js').FinanceAccount} FinanceAccount */
/** @typedef {import('@/lib/domain/types.js').FinanceObservation} FinanceObservation */
/** @typedef {import('@/lib/domain/types.js').Trade} Trade */
/** @typedef {import('@/lib/domain/types.js').Price} Price */

/** The kind as the add form offers it. */
/** @type {Record<FinanceAccount['kind'], string>} */
const KIND_CHOICES = { cash: 'Cash', investment: 'Investment', asset: 'Asset', liability: 'Debt' };

/** A holding's tax class as its panel offers it (ADR 0083), with its rate. */
/** @type {Record<FinanceAccount['taxClass'], string>} */
const TAX_CLASS_CHOICES = {
  standard: 'Standard, ' + limits.financeCapitalGainsTaxPercent + '%',
  government_bonds: 'Government bonds, ' + limits.financeGovernmentBondTaxPercent + '%',
};

/**
 * The Finances screen's account panel (#114), opened by `?account=<id>`:
 * what the account is worth, recorded the way it is valued -- balances
 * (FinanceBalances) or, for a holding, trades and prices (FinanceHoldings,
 * #116, #117) under what the holding earned (`position`, ADR 0051). Every
 * write posts first and then re-reads the screen, win or lose, so the table
 * and net worth show what was really saved.
 *
 * The rest of an account's life is here too (#115): the name saves when you
 * leave it; a holding's tax class -- the rate its gain is taxed at, ADR
 * 0083 -- saves when you pick one; Archive takes a closed account out of the table, keeping its
 * data, and Restore puts it back; Delete asks first and removes the account
 * with everything recorded on it -- except a synced account, which the next
 * sync would create again: Archive only.
 *
 * Mounted with `key={account.id}`, so selecting another account starts clean.
 *
 * @param {{
 *   account: FinanceAccount,
 *   balances: FinanceObservation[],
 *   trades: Trade[],
 *   prices: Price[],
 *   position?: import('@/components/FinanceHoldings.js').Position | null,
 *   todayKey: string,
 *   place: import('@/components/finance.js').FinancesPlace,
 * }} props `position`: a holding's returns, from investmentReturns
 */
export default function FinanceAccountDetail({ account, balances, trades, prices, position = null, todayKey, place }) {
  const closed = financesHref({ ...place, account: null });
  const router = useRouter();
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [isSaving, setIsSaving] = useState(false);
  const [name, setName] = useState(account.name);
  const [, startTransition] = useTransition();

  useEffect(() => {
    /** @param {KeyboardEvent} event */
    function onKeyDown(event) {
      if (event.key !== 'Escape') return;
      const target = /** @type {HTMLElement | null} */ (event.target);
      if (target && target.tagName === 'INPUT') return;
      router.push(closed, { scroll: false });
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [router, closed]);

  /**
   * One write, then a re-read of the screen whatever the answer: the panel
   * never keeps showing a story that was not saved.
   *
   * @param {string} url
   * @param {RequestInit} init
   * @returns {Promise<boolean>} whether it was saved
   */
  async function write(url, init) {
    setIsSaving(true);
    setError(null);
    let saved = true;
    try {
      await request(url, init);
    } catch (caught) {
      setError(messageOf(caught));
      saved = false;
    }
    setIsSaving(false);
    startTransition(() => router.refresh());
    return saved;
  }

  /** @param {string} url @param {Record<string, unknown>} body */
  const patch = (url, body) =>
    write(url, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  async function commitName() {
    const trimmed = name.trim();
    if (trimmed === '' || trimmed === account.name) {
      setName(account.name);
      return;
    }
    if (!(await patch(accountUrl(account.id), { name: trimmed }))) setName(account.name);
  }

  async function removeAccount() {
    const confirmed = window.confirm(
      'Delete ' + account.name + ' with everything recorded on it? This cannot be undone. To keep its past, archive it instead.'
    );
    if (!confirmed) return;
    if (await write(accountUrl(account.id), { method: 'DELETE' })) router.push(closed, { scroll: false });
  }

  return (
    <aside id="card-finance-account" className="card">
      <div className="card-head">
        <span className="eyebrow">{KIND_LABELS[account.kind]}</span>
        <button
          type="button"
          className="btn-ghost"
          aria-label="Esc: close the panel"
          onClick={() => router.push(closed, { scroll: false })}
        >
          Esc
        </button>
      </div>
      <div className="card-body">
        <div className="field">
          <label className="caption" htmlFor="f-account-name">Name</label>
          <input
            id="f-account-name"
            className="input"
            value={name}
            onChange={(event) => setName(event.target.value)}
            onBlur={commitName}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
              if (event.key === 'Escape') {
                setName(account.name);
                event.currentTarget.blur();
              }
            }}
          />
        </div>
        {account.valuation === 'units' && (
          <div className="field">
            <span className="caption">Gain taxed as</span>
            <div className="segmented" role="group" aria-label="Gain taxed as">
              {TAX_CLASSES.map((choice) => {
                const on = (account.taxClass ?? 'standard') === choice;
                return (
                  <button
                    key={choice}
                    type="button"
                    className={'seg' + (on ? ' is-on' : '')}
                    aria-pressed={on}
                    disabled={isSaving}
                    onClick={() => {
                      if (!on) patch(accountUrl(account.id), { taxClass: choice });
                    }}
                  >
                    {TAX_CLASS_CHOICES[/** @type {FinanceAccount['taxClass']} */ (choice)]}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {account.archivedOn !== null && (
          <p className="caption finance-hint">
            Archived on {shortDate(account.archivedOn, todayKey)}. It still counts in the history before that day.
          </p>
        )}
        {error !== null && (
          <p className="caption is-error" role="alert">
            {error}
          </p>
        )}

        {account.valuation === 'units' ? (
          <FinanceHoldings
            account={account}
            trades={trades}
            prices={prices}
            position={position}
            write={write}
            refuse={setError}
            isSaving={isSaving}
            todayKey={todayKey}
          />
        ) : (
          <FinanceBalances
            account={account}
            balances={balances}
            write={write}
            refuse={setError}
            isSaving={isSaving}
            todayKey={todayKey}
          />
        )}

        <div className="detail-actions">
          {account.archivedOn === null ? (
            <button
              type="button"
              className="btn-ghost"
              disabled={isSaving}
              onClick={() => patch(accountUrl(account.id), { archived: true })}
            >
              Archive
            </button>
          ) : (
            <button
              type="button"
              className="btn-ghost"
              disabled={isSaving}
              onClick={() => patch(accountUrl(account.id), { archived: false })}
            >
              Restore
            </button>
          )}
          {!isSyncedAccount(account) && (
            <button type="button" className="btn-danger" disabled={isSaving} onClick={removeAccount}>
              Delete
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}

/**
 * How to add an account, under Manage at the bottom of the screen (ADR
 * 0048): a name and a kind, and for an investment whether it is valued by
 * balance or by units (#116) -- the only kind for which the choice means
 * something. The new account's panel opens at once beside the Net worth card,
 * ready for its first balance or trade, and the page goes up to it.
 * Rendered without a card of its own: Manage's fold is the card.
 *
 * @param {{ place: import('@/components/finance.js').FinancesPlace }} props
 */
export function FinanceAddAccount({ place }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [kind, setKind] = useState(/** @type {FinanceAccount['kind']} */ ('cash'));
  const [valuation, setValuation] = useState(/** @type {FinanceAccount['valuation']} */ ('balance'));
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [isSaving, setIsSaving] = useState(false);
  const [, startTransition] = useTransition();

  /** @param {import('react').FormEvent} event */
  async function addAccount(event) {
    event.preventDefault();
    setIsSaving(true);
    setError(null);
    try {
      const { account } = await request('/api/accounts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(kind === 'investment' ? { name, kind, valuation } : { name, kind }),
      });
      // Its panel is at the top, beside the Net worth card: go up to it.
      router.push(financesHref({ ...place, account: account.id }));
    } catch (caught) {
      setError(messageOf(caught));
    }
    setIsSaving(false);
    startTransition(() => router.refresh());
  }

  return (
    <div className="finance-manage-body">
      <p className="caption finance-hint">To keep an account current, select it in the Net worth table. To add one:</p>
      {error !== null && (
        <p className="caption is-error" role="alert">
          {error}
        </p>
      )}
      <form onSubmit={addAccount}>
        <div className="field">
          <label className="caption" htmlFor="f-name">Name</label>
          <input id="f-name" className="input" value={name} onChange={(event) => setName(event.target.value)} />
        </div>
        <div className="field">
          <span className="caption">Kind</span>
          <div className="segmented" role="group" aria-label="Kind">
            {ACCOUNT_KINDS.map((choice) => (
              <button
                key={choice}
                type="button"
                className={'seg' + (kind === choice ? ' is-on' : '')}
                aria-pressed={kind === choice}
                onClick={() => setKind(/** @type {FinanceAccount['kind']} */ (choice))}
              >
                {KIND_CHOICES[/** @type {FinanceAccount['kind']} */ (choice)]}
              </button>
            ))}
          </div>
        </div>
        {kind === 'investment' && (
          <div className="field">
            <span className="caption">Valued by</span>
            <div className="segmented" role="group" aria-label="Valued by">
              {ACCOUNT_VALUATIONS.map((choice) => (
                <button
                  key={choice}
                  type="button"
                  className={'seg' + (valuation === choice ? ' is-on' : '')}
                  aria-pressed={valuation === choice}
                  onClick={() => setValuation(/** @type {FinanceAccount['valuation']} */ (choice))}
                >
                  {choice === 'balance' ? 'Balance' : 'Units and price'}
                </button>
              ))}
            </div>
          </div>
        )}
        <button type="submit" className="btn-ghost" disabled={isSaving || name.trim() === ''}>
          Add account
        </button>
      </form>
    </div>
  );
}
