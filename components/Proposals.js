'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { messageOf, request } from '@/components/request.js';

/**
 * @typedef {object} ProposalRow one proposal waiting, as Home shows it
 * @property {string} id the action record's id
 * @property {string} text its receipt line: "Spent € 12.50 — pranzo"
 * @property {boolean} [needsAccount] money nothing says the account of: the
 *   row asks for it before it can be accepted (ADR 0100)
 * @property {string} from where it was read: "From your note on 3 Dec"
 */

/**
 * The rows of the proposals waiting for you (ADR 0080): what the system read
 * and did not make on its own -- money the model read off a note or a
 * capture -- each with Accept and Discard. Pure, for the render test.
 *
 * @param {{
 *   proposals: readonly ProposalRow[],
 *   accounts?: readonly { id: string, name: string }[],
 *   picked?: Readonly<Record<string, string>>,
 *   onPick?: (id: string, accountId: string) => void,
 *   pending: string | null,
 *   errors: Readonly<Record<string, string>>,
 *   onAccept: (id: string) => void,
 *   onDiscard: (id: string) => void,
 * }} props `pending` the proposal a request runs for;
 *   `picked` the account chosen for a proposal, by its id
 */
export function ProposalsView({ proposals, accounts = [], picked = {}, onPick = () => {}, pending, errors, onAccept, onDiscard }) {
  if (proposals.length === 0) return null;
  return (
    <section className="home-section span-12" aria-labelledby="home-proposals">
      <h2 id="home-proposals" className="subhead">
        To accept
      </h2>
      <ul className="home-rows">
        {proposals.map((proposal) => (
          <li key={proposal.id} className="home-row proposal-row">
            <span className="home-row-text">
              {proposal.text}
              <span className="caption"> · {proposal.from}</span>
            </span>
            <span className="proposal-actions">
              {proposal.needsAccount === true && (
                <select className="input" aria-label={'Account for: ' + proposal.text} value={picked[proposal.id] ?? ''} disabled={pending !== null} onChange={(event) => onPick(proposal.id, event.target.value)}>
                  <option value="">Which account?</option>
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}
                    </option>
                  ))}
                </select>
              )}
              <button type="button" className="btn-ghost" aria-label={'Accept: ' + proposal.text} disabled={pending !== null || (proposal.needsAccount === true && !picked[proposal.id])} onClick={() => onAccept(proposal.id)}>
                Accept
              </button>
              <button type="button" className="link-btn" aria-label={'Discard: ' + proposal.text} disabled={pending !== null} onClick={() => onDiscard(proposal.id)}>
                Discard
              </button>
            </span>
            {errors[proposal.id] !== undefined && (
              <span className="caption is-error" role="status">
                {errors[proposal.id]}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The proposals waiting for you on Home, read by the page from the registry
 * (`pendingProposals`). Accept or Discard POSTs to
 * /api/actions/[id]/accept or /discard, then the page is re-read so the row
 * goes and what was made shows; a refusal is said on its row. One request at
 * a time.
 *
 * @param {{ proposals: readonly ProposalRow[], accounts: readonly { id: string, name: string }[] }} props
 */
export default function Proposals({ proposals, accounts }) {
  const router = useRouter();
  const [, startRefresh] = useTransition();
  const [pending, setPending] = useState(/** @type {string | null} */ (null));
  const [picked, setPicked] = useState(/** @type {Record<string, string>} */ ({}));
  const [errors, setErrors] = useState(/** @type {Record<string, string>} */ ({}));

  /**
   * @param {string} id
   * @param {'accept' | 'discard'} what
   */
  async function decide(id, what) {
    if (pending !== null) return;
    setPending(id);
    setErrors(({ [id]: _dropped, ...rest }) => rest);
    try {
      await request('/api/actions/' + encodeURIComponent(id) + '/' + what, {
        method: 'POST',
        ...(what === 'accept' && picked[id] ? { body: JSON.stringify({ accountId: picked[id] }) } : {}),
      });
    } catch (caught) {
      setErrors((current) => ({ ...current, [id]: messageOf(caught) }));
    }
    setPending(null);
    startRefresh(() => router.refresh());
  }

  return <ProposalsView proposals={proposals} accounts={accounts} picked={picked} onPick={(id, accountId) => setPicked((current) => ({ ...current, [id]: accountId }))} pending={pending} errors={errors} onAccept={(id) => decide(id, 'accept')} onDiscard={(id) => decide(id, 'discard')} />;
}
