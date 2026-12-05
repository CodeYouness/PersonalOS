import Link from 'next/link';

import { dayLabel } from '@/components/format.js';
import { journalHref } from '@/components/journal.js';

/**
 * The Journal's recent days (ADR 0078): every day in the window with
 * something written, newest first -- its date, how many entries, how its
 * first entry opens -- each a link to that day. The day open is marked. With
 * nothing written in the window, one quiet line. Above them, a field that
 * searches everything you wrote and said (ADR 0087) on the Search screen.
 *
 * @param {{
 *   days: import('@/lib/domain/derive/journal.js').JournalDay[],
 *   dayKey: string,
 *   windowDays: number,
 * }} props `dayKey`: the day the Journal shows
 */
export default function JournalDays({ days, dayKey, windowDays }) {
  return (
    <aside id="card-journal-days" className="card span-4" aria-labelledby="journal-days-head">
      <div className="card-head">
        <span id="journal-days-head" className="eyebrow">Written lately</span>
        <span className="caption">Last {windowDays} days</span>
      </div>
      <div className="card-body">
        <form className="search-form" action="/search" method="get" role="search">
          <input className="input" type="search" name="q" placeholder="Search everything you wrote" aria-label="Search everything you wrote" maxLength={200} />
          <button type="submit" className="visually-hidden">
            Search
          </button>
        </form>
        {days.length === 0 ? (
          <p className="caption">Nothing written in the last {windowDays} days</p>
        ) : (
          <ul className="journal-days">
            {days.map((day) => (
              <li key={day.date}>
                <Link
                  className={'journal-days-row' + (day.date === dayKey ? ' is-selected' : '')}
                  href={journalHref(day.date)}
                  aria-current={day.date === dayKey ? 'date' : undefined}
                >
                  <span className="journal-days-top">
                    <span className="journal-days-date">{dayLabel(day.date)}</span>
                    {day.count > 1 && <span className="caption num">{day.count} entries</span>}
                  </span>
                  <span className="journal-days-opening">{day.opening}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
