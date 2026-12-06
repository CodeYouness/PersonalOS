'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { messageOf, request } from '@/components/request.js';

/** @typedef {import('@/lib/domain/types.js').Insight} Insight */
/** @typedef {import('@/lib/coach/reading.js').ReadingItem} ReadingItem */

/** What an item is, as the card words it. */
export const KIND_LABELS = { observation: 'Observation', push: 'Commitment due', proposal: 'Proposal' };

/**
 * What the card shows below the button, by the last reading's outcome.
 *
 * @typedef {(
 *   { state: 'idle' } |
 *   { state: 'reading' } |
 *   { state: 'done', items: ReadingItem[], dropped: number } |
 *   { state: 'no-model' } |
 *   { state: 'failed', message: string }
 * )} ReadingView
 */

/**
 * The coach's weekly reading on the Review screen (ADR 0091). The button
 * asks the strong model to read the week -- on your command only, so it
 * never runs when the page loads -- and each item it writes is kept or
 * discarded, one at a time. Kept ones stay under the week, with what they
 * rest on, and can be forgotten; a discarded one is not said again.
 *
 * `view` is a prop only so a test can draw a state without a request.
 *
 * @param {{ week: string, kept: Insight[], view?: ReadingView }} props
 */
export default function ReviewReading({ week, kept, view: initialView = { state: 'idle' } }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [view, setView] = useState(/** @type {ReadingView} */ (initialView));
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [isActing, setIsActing] = useState(false);

  async function read() {
    setView({ state: 'reading' });
    setError(null);
    try {
      const response = await fetch('/api/coach/reading', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ week }),
      });
      const payload = await response.json().catch(() => null);
      if (payload?.outcome === 'reading') setView({ state: 'done', items: payload.items, dropped: payload.dropped });
      else if (payload?.outcome === 'no-model') setView({ state: 'no-model' });
      else setView({ state: 'failed', message: payload?.message ?? 'The coach did not answer' });
    } catch {
      setView({ state: 'failed', message: 'Could not reach the server' });
    }
    startTransition(() => router.refresh());
  }

  /**
   * @param {ReadingItem} item
   * @param {'kept' | 'discarded'} status
   */
  async function decide(item, status) {
    setIsActing(true);
    setError(null);
    try {
      await request('/api/insights', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ week, kind: item.kind, text: item.text, cites: item.cites.map((cite) => cite.ref), status }),
      });
      setView((now) => (now.state === 'done' ? { ...now, items: now.items.filter((other) => other !== item) } : now));
    } catch (caught) {
      setError(messageOf(caught));
    }
    setIsActing(false);
    startTransition(() => router.refresh());
  }

  /** @param {Insight} insight */
  async function forget(insight) {
    setIsActing(true);
    setError(null);
    try {
      await request('/api/insights/' + insight.id, { method: 'DELETE' });
    } catch (caught) {
      setError(messageOf(caught));
    }
    setIsActing(false);
    startTransition(() => router.refresh());
  }

  return (
    <article id="card-reading" className="card span-12">
      <div className="card-head">
        <span className="eyebrow">The coach</span>
        <span className="caption">Reads the week&rsquo;s figures, never the journal &middot; nothing is kept unless you keep it</span>
      </div>
      <div className="card-body">
        {kept.length > 0 && (
          <ul className="reading-list" aria-label="Kept">
            {kept.map((insight) => (
              <li key={insight.id} className="reading-item">
                <span className="caption">{KIND_LABELS[insight.kind]}</span>
                <p className="reading-text">{insight.text}</p>
                <div className="reading-actions">
                  <button type="button" className="btn-ghost" onClick={() => forget(insight)} disabled={isActing}>
                    Forget
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {view.state === 'done' && view.items.length > 0 && (
          <ul className="reading-list" aria-label="New reading">
            {view.items.map((item) => (
              <li key={item.text} className="reading-item is-new">
                <span className="caption">{KIND_LABELS[item.kind]}</span>
                <p className="reading-text">{item.text}</p>
                <ul className="reading-cites">
                  {item.cites.map((cite) => (
                    <li key={cite.ref} className="caption">{cite.label}</li>
                  ))}
                </ul>
                <div className="reading-actions">
                  <button type="button" className="btn-ghost" onClick={() => decide(item, 'discarded')} disabled={isActing}>
                    Discard
                  </button>
                  <button type="button" className="btn-ghost" onClick={() => decide(item, 'kept')} disabled={isActing}>
                    Keep
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {view.state === 'done' && view.items.length === 0 && (
          <p className="caption">Nothing new worth a sentence this week.</p>
        )}
        {view.state === 'done' && view.dropped > 0 && (
          <p className="caption">
            {view.dropped === 1 ? 'One item was' : view.dropped + ' items were'} left out: it broke one of the coach&rsquo;s rules.
          </p>
        )}
        {view.state === 'no-model' && <p className="caption">No model configured: the coach needs one to read.</p>}
        {view.state === 'failed' && (
          <p className="caption is-error" role="alert">
            {view.message}. Try again.
          </p>
        )}
        {error !== null && (
          <p className="caption is-error" role="alert">
            {error}
          </p>
        )}

        <div className="reading-actions">
          <span className="caption">On the strong model, about one cent a reading.</span>
          <button type="button" className="btn-ghost" onClick={read} disabled={view.state === 'reading' || isActing}>
            {view.state === 'reading' ? 'Reading…' : kept.length > 0 || view.state === 'done' ? 'Read again' : 'Read the week'}
          </button>
        </div>
      </div>
    </article>
  );
}
