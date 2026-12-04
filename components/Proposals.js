'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { messageOf, request } from '@/components/request.js';

/**
 * @typedef {object} ProposalRow one proposal waiting, as Home shows it
 * @property {string} id the action record's id
 * @property {string} text its receipt line: "Spent € 12.50 — pranzo"
 * @property {string} from where it was read: "From your note on 3 Dec"
 */

/**
 * The rows of the proposals waiting for you (ADR 0080): what the system read
 * and did not make on its own -- money the model read off a note or a
 * capture -- each with Accept and Discard. Pure, for the render test.
 *
 * @param {{
 *   proposals: readonly ProposalRow[],
 *   pending: string | null,
 *   errors: Readonly<Record<string, string>>,
 *   onAccept: (id: string) => void,
 *   onDiscard: (id: string) => void,
 * }} props `pending` the proposal a request runs for
 */
export function ProposalsView({ proposals, pending, errors, onAccept, onDiscard }) {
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
              <button type="button" className="btn-ghost" aria-label={'Accept: ' + proposal.text} disabled={pending !== null} onClick={() => onAccept(proposal.id)}>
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
 * @param {{ proposals: readonly ProposalRow[] }} props
 */
export default function Proposals({ proposals }) {
  const router = useRouter();
  const [, startRefresh] = useTransition();
  const [pending, setPending] = useState(/** @type {string | null} */ (null));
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
      await request('/api/actions/' + encodeURIComponent(id) + '/' + what, { method: 'POST' });
    } catch (caught) {
      setErrors((current) => ({ ...current, [id]: messageOf(caught) }));
    }
    setPending(null);
    startRefresh(() => router.refresh());
  }

  return <ProposalsView proposals={proposals} pending={pending} errors={errors} onAccept={(id) => decide(id, 'accept')} onDiscard={(id) => decide(id, 'discard')} />;
}
