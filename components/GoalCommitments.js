'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { messageOf, request } from '@/components/request.js';
import { limits } from '@/personalos.config.js';

/** @typedef {import('@/lib/domain/types.js').Commitment} Commitment */

/**
 * The if-then commitments on a goal (ADR 0090), under its fields in the Goals
 * panel: "if this happens, then I do that", made by you. Each one comes back
 * on Home when the goal slips; this lists them, makes a new one, and drops or
 * deletes one. A dropped one stays listed, faded, so what you once promised
 * is not lost.
 *
 * Named "If–then" on screen, never "Commitments": that is Today's list of
 * open tasks (ADR 0074).
 *
 * @param {{
 *   goalId: string,
 *   goalDone: boolean,
 *   slipped: { slipped: number | null, targetPassed: boolean },
 *   commitments: Commitment[],
 * }} props
 */
export default function GoalCommitments({ goalId, goalDone, slipped, commitments }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [draft, setDraft] = useState({ when: '', action: '' });
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [isActing, setIsActing] = useState(false);
  const isSlipping = slipped.slipped !== null || slipped.targetPassed;

  /** @param {() => Promise<void>} send */
  async function write(send) {
    setIsActing(true);
    setError(null);
    try {
      await send();
    } catch (caught) {
      setError(messageOf(caught));
    }
    setIsActing(false);
    startTransition(() => router.refresh());
  }

  async function make() {
    await write(async () => {
      await request('/api/commitments', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ goalId, when: draft.when, action: draft.action }),
      });
      setDraft({ when: '', action: '' });
    });
  }

  /** @param {Commitment} commitment */
  async function drop(commitment) {
    await write(async () => {
      await request('/api/commitments/' + commitment.id + '/drop', { method: 'POST' });
    });
  }

  /** @param {Commitment} commitment */
  async function remove(commitment) {
    if (!window.confirm('Delete this if–then? This cannot be undone. Drop keeps it listed instead.')) return;
    await write(async () => {
      await request('/api/commitments/' + commitment.id, { method: 'DELETE' });
    });
  }

  return (
    <section className="goal-commitments" aria-labelledby="goal-commitments-head">
      <h3 id="goal-commitments-head" className="caption">If&ndash;then</h3>
      {commitments.length === 0 && (
        <p className="caption">
          No if&ndash;then yet. Say what you will do when this goal slips; it comes back on Home when it does.
        </p>
      )}
      <ul className="commitment-list">
        {commitments.map((commitment) => (
          <li key={commitment.id} className={'commitment-row' + (commitment.droppedOn === null ? '' : ' is-dropped')}>
            <p className="commitment-text">
              If {commitment.when}, then {commitment.action}.
            </p>
            {commitment.droppedOn !== null ? (
              <span className="caption">Dropped</span>
            ) : (
              isSlipping && !goalDone && <span className="badge badge-warm">Due now</span>
            )}
            <div className="commitment-actions">
              {commitment.droppedOn === null && (
                <button type="button" className="btn-ghost" onClick={() => drop(commitment)} disabled={isActing}>
                  Drop
                </button>
              )}
              <button type="button" className="btn-danger" onClick={() => remove(commitment)} disabled={isActing}>
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
      {!goalDone && (
        <form
          className="commitment-form"
          onSubmit={(event) => {
            event.preventDefault();
            void make();
          }}
        >
          <input
            className="input"
            type="text"
            aria-label="If"
            placeholder="If: I skip two sessions in a week"
            maxLength={limits.commitmentLineMaxLength}
            value={draft.when}
            onChange={(event) => setDraft((now) => ({ ...now, when: event.target.value }))}
          />
          <input
            className="input"
            type="text"
            aria-label="Then"
            placeholder="Then: I book Saturday morning"
            maxLength={limits.commitmentLineMaxLength}
            value={draft.action}
            onChange={(event) => setDraft((now) => ({ ...now, action: event.target.value }))}
          />
          <button
            type="submit"
            className="btn-ghost"
            disabled={isActing || draft.when.trim() === '' || draft.action.trim() === ''}
          >
            Add if&ndash;then
          </button>
        </form>
      )}
      {error !== null && (
        <p className="caption is-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
