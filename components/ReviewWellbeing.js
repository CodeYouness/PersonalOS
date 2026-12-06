'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { monthLabel } from '@/components/format.js';
import { messageOf, request } from '@/components/request.js';
import { wellbeingScore } from '@/lib/domain/derive/wellbeing.js';
import { WELLBEING_SCALE } from '@/personalos.config.js';

/** @typedef {import('@/lib/domain/types.js').WellbeingCheck} WellbeingCheck */

/**
 * The monthly wellbeing scale on the Review screen (ADR 0092): the WHO-5,
 * asked once a month. While this month has no answers the five statements
 * are asked, one tap each; once answered, the score out of 100 and last
 * answered month's, with Change to answer again. Nothing here is a verdict:
 * the score is shown as it is, never coloured (docs/design/ui-rules.md).
 *
 * @param {{ month: string, current: WellbeingCheck | null, previous: WellbeingCheck | null }} props
 */
export default function ReviewWellbeing({ month, current, previous }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [editing, setEditing] = useState(current === null);
  const [answers, setAnswers] = useState(/** @type {(number | null)[]} */ (current?.answers ?? WELLBEING_SCALE.items.map(() => null)));
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [isActing, setIsActing] = useState(false);
  const complete = answers.every((answer) => answer !== null);

  async function save() {
    setIsActing(true);
    setError(null);
    try {
      await request('/api/wellbeing/' + month, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ answers }),
      });
      setEditing(false);
    } catch (caught) {
      setError(messageOf(caught));
    }
    setIsActing(false);
    startTransition(() => router.refresh());
  }

  return (
    <article id="card-wellbeing" className="card span-12">
      <div className="card-head">
        <span className="eyebrow">Wellbeing, {monthLabel(month)}</span>
        <span className="caption">{WELLBEING_SCALE.name} &middot; once a month</span>
      </div>
      <div className="card-body">
        {!editing && current !== null && (
          <div className="wellbeing-score">
            <p>
              <span className="num wellbeing-number">{wellbeingScore(current)}</span> <span className="caption">out of 100</span>
            </p>
            {previous !== null && (
              <span className="caption">
                {monthLabel(previous.month)}: <span className="num">{wellbeingScore(previous)}</span>
              </span>
            )}
            <button type="button" className="btn-ghost" onClick={() => setEditing(true)}>
              Change
            </button>
          </div>
        )}
        {editing && (
          <>
            <p className="caption">{WELLBEING_SCALE.intro}</p>
            <ol className="wellbeing-items">
              {WELLBEING_SCALE.items.map((item, index) => (
                <li key={item}>
                  <p className="wellbeing-item">{item}</p>
                  <div className="segmented wellbeing-answers" role="group" aria-label={item}>
                    {WELLBEING_SCALE.answers.map(({ score, label }) => (
                      <button
                        key={score}
                        type="button"
                        className={'seg' + (answers[index] === score ? ' is-on' : '')}
                        aria-pressed={answers[index] === score}
                        onClick={() => setAnswers((now) => now.map((answer, i) => (i === index ? score : answer)))}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ol>
            <div className="reading-actions">
              <span className="caption">Five taps, about a minute. Answering again corrects this month.</span>
              {current !== null && (
                <button type="button" className="btn-ghost" onClick={() => setEditing(false)} disabled={isActing}>
                  Cancel
                </button>
              )}
              <button type="button" className="btn-ghost" onClick={save} disabled={isActing || !complete}>
                Save
              </button>
            </div>
          </>
        )}
        {error !== null && (
          <p className="caption is-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </article>
  );
}
