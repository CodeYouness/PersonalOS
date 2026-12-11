import Link from 'next/link';

import { dayLabel } from '@/components/format.js';

/** @typedef {import('@/lib/domain/derive/experiments.js').ChallengeReading} ChallengeReading */

/** @param {number} count @param {string} one @param {string} many */
const counted = (count, one, many) => String(count) + ' ' + (count === 1 ? one : many);

/** What a strip cell says to a screen reader, by its state. */
const STATE_WORDS = Object.freeze({
  future: 'to come',
  off: 'nothing scheduled',
  unrecorded: 'nothing recorded',
  full: 'every habit kept',
  high: 'most habits kept',
  mid: 'some habits kept',
  low: 'few habits kept',
  zero: 'no habit kept',
});

/**
 * The challenge on Today (ADR 0098): the experiment being run, when it is
 * measured by habits -- which day it is, the full days so far and the run,
 * one cell per day, and each habit with today and its days kept. The habits
 * are ticked where they always are, in the check-in; this only reads them
 * back. Presentational: the page reads and derives (`challengeReading`).
 * Absent when no experiment with habits is running.
 *
 * @param {{
 *   change: string,
 *   reading: ChallengeReading,
 *   ended: boolean,
 *   lastDay: string,
 * }} props
 */
export default function HomeChallenge({ change, reading, ended, lastDay }) {
  const head = ended
    ? 'Ended ' + dayLabel(lastDay) + ' · ' + counted(reading.fullDays, 'full day', 'full days') + ' of ' + reading.length + ' · a review closes it'
    : 'Day ' + reading.day + ' of ' + reading.length + ' · ' + counted(reading.fullDays, 'full day', 'full days') +
      (reading.run > 1 ? ' · ' + reading.run + ' in a row' : '');
  return (
    <section className="home-section span-12" aria-labelledby="home-challenge">
      <h2 id="home-challenge" className="subhead">{change}</h2>
      <p className="caption">{head}</p>
      <div className="heat-cells challenge-strip" role="list" aria-label="The challenge, day by day">
        {reading.days.map((cell) => (
          <i
            key={cell.date}
            className="heat-cell"
            data-v={cell.state}
            role="listitem"
            aria-label={dayLabel(cell.date) + ': ' + STATE_WORDS[cell.state]}
            title={dayLabel(cell.date)}
          />
        ))}
      </div>
      <ul className="home-rows">
        {reading.habits.map(({ habit, kept, scheduled, today }) => (
          <li key={habit.id}>
            <Link className="home-row" href="/review#habits">
              <span className={'home-row-lead' + (today === true ? ' is-kept' : '')}>
                {today === null ? 'Off today' : today ? 'Done' : 'To do'}
              </span>
              <span className="home-row-text">{habit.label}</span>
              <span className="home-row-meta num">
                {kept}/{scheduled}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
