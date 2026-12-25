'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import ChallengeSummary from '@/components/ChallengeSummary.js';
import { dayLabel } from '@/components/format.js';
import { messageOf, request } from '@/components/request.js';
import { daysBetween, shiftDayKey } from '@/lib/domain/dates.js';
import { experimentDay, experimentLength, experimentStatus, lastDayOf } from '@/lib/domain/derive/experiments.js';
import { EXPERIMENT_VERDICTS, limits } from '@/personalos.config.js';

/** @typedef {import('@/lib/domain/types.js').Experiment} Experiment */

/** @param {number} count */
const dayCount = (count) => String(count) + (count === 1 ? ' day' : ' days');

/** The stretch the declare form offers first: two weeks. */
const DEFAULT_DAYS = 14;

/**
 * Where an experiment stands, in one line: its days and what is next.
 *
 * @param {Experiment} experiment
 * @param {string} todayKey
 * @returns {string}
 */
export function experimentLine(experiment, todayKey) {
  const length = dayCount(experimentLength(experiment));
  switch (experimentStatus(experiment, todayKey)) {
    case 'planned':
      return 'Starts ' + dayLabel(experiment.from) + ' · ' + length;
    case 'running':
      return 'Day ' + String(experimentDay(experiment, todayKey)) + ' of ' + String(experimentLength(experiment)) +
        ' · until ' + dayLabel(experiment.to);
    case 'due':
      return 'Ended ' + dayLabel(experiment.to) + ' · ' + length + ' · a review closes it';
    default:
      return dayLabel(experiment.from) + ' to ' + dayLabel(lastDayOf(experiment)) + ' · ' + length +
        (lastDayOf(experiment) < experiment.to ? ', ended early' : '');
  }
}

/**
 * The Review screen's experiments (ADR 0089): every one still open and those
 * that ran in the week on screen, a way to close one with a verdict, and a
 * form to declare the next while none is open. One at a time: two together
 * could not tell which change did what, and the store refuses shared days.
 *
 * Every write goes through `/api/experiments`; a refusal says so in the
 * store's words and the screen refreshes to what is really saved.
 *
 * An experiment may be measured by habits (ADR 0098) -- a challenge: they
 * are chosen when it is declared and named under it, and Today reads it
 * back day by day. Its reading so far, or over all its days once they are
 * over, is under it here, before the verdict (`ChallengeSummary`).
 *
 * @param {{
 *   experiments: Experiment[],
 *   habitsOf?: Record<string, string[]>,
 *   summaries?: Record<string, import('@/lib/domain/derive/experiments.js').ChallengeSummary>,
 *   habitChoices?: { id: string, label: string }[],
 *   todayKey: string,
 * }} props
 */
export default function ReviewExperiments({ experiments, habitsOf = {}, summaries = {}, habitChoices = [], todayKey }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [isActing, setIsActing] = useState(false);
  const [closing, setClosing] = useState(/** @type {string | null} */ (null));
  const [verdict, setVerdict] = useState(/** @type {string | null} */ (null));
  const [note, setNote] = useState('');
  const [draft, setDraft] = useState({ change: '', measure: '', from: todayKey, days: String(DEFAULT_DAYS) });
  const [chosen, setChosen] = useState(/** @type {string[]} */ ([]));

  const open = experiments.filter((experiment) => experiment.closedOn === null);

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

  async function declare() {
    const days = Number.parseInt(draft.days, 10);
    if (!Number.isInteger(days)) {
      setError('Say how many days it runs');
      return;
    }
    await write(async () => {
      await request('/api/experiments', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          change: draft.change,
          measure: draft.measure,
          from: draft.from,
          to: shiftDayKey(draft.from, days - 1),
          habitIds: chosen,
        }),
      });
      setDraft({ change: '', measure: '', from: todayKey, days: String(DEFAULT_DAYS) });
      setChosen([]);
    });
  }

  /** @param {string} id */
  async function close(id) {
    await write(async () => {
      await request('/api/experiments/' + id + '/close', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ verdict, note }),
      });
      setClosing(null);
      setVerdict(null);
      setNote('');
    });
  }

  /** @param {Experiment} experiment */
  async function remove(experiment) {
    const confirmed = window.confirm('Delete the experiment "' + experiment.change + '"? This cannot be undone.');
    if (!confirmed) return;
    await write(async () => {
      await request('/api/experiments/' + experiment.id, { method: 'DELETE' });
    });
  }

  return (
    <article id="card-experiments" className="card span-12">
      <div className="card-head">
        <span className="eyebrow">Experiments</span>
        <span className="caption">One at a time &middot; the only ground for saying a change did something</span>
      </div>
      <div className="card-body">
        {experiments.length === 0 && <p className="caption">No experiment this week.</p>}
        <ul className="experiment-list">
          {experiments.map((experiment) => {
            const status = experimentStatus(experiment, todayKey);
            return (
              <li key={experiment.id} className="experiment-row" data-status={status}>
                <div className="experiment-what">
                  <p className="experiment-change">{experiment.change}</p>
                  <span className="caption">{experimentLine(experiment, todayKey)}</span>
                  {experiment.measure !== '' && <span className="caption">Watching: {experiment.measure}</span>}
                  {(habitsOf[experiment.id] ?? []).length > 0 && (
                    <span className="caption">Habits: {(habitsOf[experiment.id] ?? []).join(' · ')}</span>
                  )}
                  {experiment.note !== '' && <p className="experiment-note">{experiment.note}</p>}
                </div>
                {experiment.verdict !== null && (
                  <span className="badge badge-tag">{EXPERIMENT_VERDICTS[experiment.verdict] ?? experiment.verdict}</span>
                )}
                {status === 'due' && <span className="badge badge-warm">To close</span>}
                <div className="experiment-actions">
                  {(status === 'running' || status === 'due') && closing !== experiment.id && (
                    <button type="button" className="btn-ghost" onClick={() => setClosing(experiment.id)} disabled={isActing}>
                      Close
                    </button>
                  )}
                  <button type="button" className="btn-danger" onClick={() => remove(experiment)} disabled={isActing}>
                    Delete
                  </button>
                </div>
                {summaries[experiment.id] !== undefined && <ChallengeSummary summary={summaries[experiment.id]} />}
                {closing === experiment.id && (
                  <div className="experiment-close">
                    <div className="segmented" role="group" aria-label="Verdict">
                      {Object.entries(EXPERIMENT_VERDICTS).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          className={'seg' + (verdict === key ? ' is-on' : '')}
                          aria-pressed={verdict === key}
                          onClick={() => setVerdict(key)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <input
                      className="input"
                      type="text"
                      aria-label="What the review says about it"
                      placeholder="What it did, in a line (optional)"
                      maxLength={limits.experimentNoteMaxLength}
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                    />
                    <div className="experiment-actions">
                      {status === 'running' && experiment.to > todayKey && (
                        <span className="caption">
                          Closing now ends it {dayCount(daysBetween(todayKey, experiment.to))} early.
                        </span>
                      )}
                      <button type="button" className="btn-ghost" onClick={() => setClosing(null)} disabled={isActing}>
                        Cancel
                      </button>
                      <button type="button" className="btn-ghost" onClick={() => close(experiment.id)} disabled={isActing || verdict === null}>
                        Close it
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {open.length === 0 && (
          <form
            className="experiment-declare"
            onSubmit={(event) => {
              event.preventDefault();
              void declare();
            }}
          >
            <span className="caption">Declare one: a change, for a stretch of days, decided before it starts.</span>
            <input
              className="input"
              type="text"
              aria-label="The change"
              placeholder="The change: phone out of the bedroom"
              maxLength={limits.experimentLineMaxLength}
              value={draft.change}
              onChange={(event) => setDraft((now) => ({ ...now, change: event.target.value }))}
            />
            <input
              className="input"
              type="text"
              aria-label="What you will watch"
              placeholder="What you will watch: energy (optional)"
              maxLength={limits.experimentLineMaxLength}
              value={draft.measure}
              onChange={(event) => setDraft((now) => ({ ...now, measure: event.target.value }))}
            />
            {habitChoices.length > 0 && (
              <fieldset className="experiment-habits">
                <legend className="caption">Measured by these habits, a challenge (optional)</legend>
                {habitChoices.map((habit) => (
                  <label key={habit.id} className="caption">
                    <input
                      type="checkbox"
                      checked={chosen.includes(habit.id)}
                      disabled={!chosen.includes(habit.id) && chosen.length >= limits.experimentHabitsMax}
                      onChange={(event) => {
                        const on = event.target.checked;
                        setChosen((now) => (on ? [...now, habit.id] : now.filter((id) => id !== habit.id)));
                      }}
                    />{' '}
                    {habit.label}
                  </label>
                ))}
              </fieldset>
            )}
            <div className="experiment-actions">
              <label className="caption">
                From{' '}
                <input
                  className="input"
                  type="date"
                  min={todayKey}
                  max={shiftDayKey(todayKey, limits.experimentStartWithinDays)}
                  value={draft.from}
                  onChange={(event) => setDraft((now) => ({ ...now, from: event.target.value }))}
                />
              </label>
              <label className="caption">
                Days{' '}
                <input
                  className="input input-target"
                  type="number"
                  min={limits.experimentMinDays}
                  max={limits.experimentMaxDays}
                  value={draft.days}
                  onChange={(event) => setDraft((now) => ({ ...now, days: event.target.value }))}
                />
              </label>
              <button type="submit" className="btn-ghost" disabled={isActing || draft.change.trim() === ''}>
                Declare
              </button>
            </div>
          </form>
        )}
        {error !== null && (
          <p className="review-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </article>
  );
}
