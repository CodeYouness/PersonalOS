import { formatDayReading } from '@/components/format.js';
import { CHALLENGE_BEFORE_DAYS } from '@/lib/domain/derive/experiments.js';
import { HABIT_SKIP_REASONS } from '@/personalos.config.js';

/** @typedef {import('@/lib/domain/derive/experiments.js').ChallengeSummary} Summary */
/** @typedef {import('@/lib/domain/derive/experiments.js').Reading} Reading */

/** @param {number | null} count */
const dayCount = (count) => String(count ?? 0) + (count === 1 ? ' day' : ' days');

/**
 * Why the days not kept were missed, the reasons given first, then the days
 * nothing was recorded and the paused ones; empty when there are none.
 *
 * @param {Summary['habits'][number]} habit
 * @returns {string}
 */
function missedLine({ missed, paused }) {
  const { unrecorded, ...given } = missed;
  return [
    ...Object.entries(given).map(([reason, days]) => ({
      days,
      label: (HABIT_SKIP_REASONS[/** @type {keyof typeof given} */ (reason)] ?? reason).toLowerCase(),
    })),
    { days: unrecorded, label: 'not recorded' },
    { days: paused, label: 'paused' },
  ]
    .filter(({ days }) => days > 0)
    .map(({ days, label }) => String(days) + ' ' + label)
    .join(' · ');
}

/**
 * Mood or energy over the challenge beside the days before it, each with the
 * days it rests on.
 *
 * @param {{ during: Reading, before: Reading }} reading
 * @returns {string}
 */
function readingLine({ during, before }) {
  const now = during.mean === null ? 'not given' : formatDayReading(during.mean) + ' over ' + dayCount(during.days);
  const window = ' in the ' + String(CHALLENGE_BEFORE_DAYS) + ' days before';
  return now + ' · ' +
    (before.mean === null ? 'not given' + window : formatDayReading(before.mean) + window + ', over ' + dayCount(before.days));
}

/**
 * What a challenge's days say, under it on the Review screen, for the review
 * that closes it: read-only, and no word on why. What to do with each habit
 * is decided in the habits list below, where the link goes.
 *
 * @param {{ summary: Summary }} props
 */
export default function ChallengeSummary({ summary }) {
  const readings = [
    { label: 'Mood', reading: summary.mood },
    { label: 'Energy', reading: summary.energy },
  ].filter(({ reading }) => reading.during.mean !== null || reading.before.mean !== null);
  return (
    <div className="challenge-summary">
      <ul>
        {summary.habits.map((habit) => {
          const missed = missedLine(habit);
          return (
            <li key={habit.id}>
              <span>{habit.label}</span>
              <span>{String(habit.kept) + ' of ' + dayCount(habit.scheduled)}</span>
              {missed !== '' && <span className="caption">{missed}</span>}
            </li>
          );
        })}
        {readings.map(({ label, reading }) => (
          <li key={label}>
            <span>{label}</span>
            <span className="caption">{readingLine(reading)}</span>
          </li>
        ))}
      </ul>
      <a className="caption" href="#habits">Keep, change or archive a habit</a>
    </div>
  );
}
