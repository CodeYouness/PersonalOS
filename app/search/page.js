import Link from 'next/link';

import { dayLabel } from '@/components/format.js';
import { goalsAddress, journalAddress, reviewAddress, taskAddress } from '@/lib/domain/addresses.js';
import { today } from '@/lib/domain/dates.js';
import { parseQuery, snippet } from '@/lib/domain/search.js';
import { getJournalEntry, getMemoryOrigin, search } from '@/lib/store.js';
import { limits } from '@/personalos.config.js';

export const dynamic = 'force-dynamic';

/** What each kind of result is called on the screen. */
const KIND_LABELS = /** @type {const} */ ({
  journal: 'Journal',
  memory: 'Memory',
  captures: 'Capture',
  tasks: 'Task',
  reviews: 'Review',
  goals: 'Goal',
  appointments: 'Appointment',
  people: 'Person',
});

/** The longest query the field takes. */
const QUERY_MAX_LENGTH = 200;

/**
 * Where a result opens, or null for a kind with no screen of its own (a
 * capture, an appointment, a person). A memory opens the journal day it was
 * drawn from, when it was drawn from an entry.
 *
 * @param {import('@/lib/domain/search.js').SearchHit} hit
 * @returns {Promise<string | null>}
 */
async function addressOf(hit) {
  switch (hit.kind) {
    case 'journal':
      return hit.day === null ? null : journalAddress(hit.day);
    case 'tasks':
      return taskAddress(hit.id);
    case 'goals':
      return goalsAddress(hit.id);
    case 'reviews':
      return hit.day === null ? null : reviewAddress(hit.day);
    case 'memory': {
      const origin = await getMemoryOrigin(hit.id);
      const entry = origin === null ? null : await getJournalEntry(origin);
      return entry === null ? null : journalAddress(entry.date);
    }
    default:
      return null;
  }
}

/**
 * Search (ADR 0087): every word you wrote or said -- the journal, memories,
 * captures, tasks, reviews, goals, appointments, people -- found by the
 * start of its words, newest first, at most `limits.searchResults`. The
 * query is in the address (`?q=`), so a search can be kept and shared with
 * yourself. Reads the store only: no model, no integration (rule 3).
 *
 * @param {{ searchParams: Promise<Record<string, string | string[] | undefined>> }} props
 */
export default async function SearchScreen({ searchParams }) {
  const { q } = await searchParams;
  const query = typeof q === 'string' ? q.slice(0, QUERY_MAX_LENGTH) : '';
  const terms = parseQuery(query);
  const hits = terms.length === 0 ? [] : await search(query);
  const addresses = await Promise.all(hits.map(addressOf));
  const year = today().slice(0, 4);

  return (
    <section id="screen-search" className="screen is-active">
      <div className="screen-grid">
        <article id="card-search" className="card span-8">
          <div className="card-head">
            <span className="eyebrow">Search</span>
          </div>
          <div className="card-body">
            <form className="search-form" action="/search" method="get" role="search">
              <input
                className="input"
                type="search"
                name="q"
                defaultValue={query}
                placeholder="Search what you wrote and said"
                aria-label="Search what you wrote and said"
                maxLength={QUERY_MAX_LENGTH}
                autoFocus={query === ''}
              />
              <button type="submit" className="btn-primary">
                Search
              </button>
            </form>
            {terms.length === 0 ? (
              <p className="caption">
                The journal, memories, captures, tasks, reviews, goals, appointments and people. Each word finds the words
                it begins, accents and capitals aside.
              </p>
            ) : hits.length === 0 ? (
              <p className="caption">Nothing found for “{query.trim()}”</p>
            ) : (
              <>
                <p className="caption">
                  {hits.length === limits.searchResults
                    ? 'The newest ' + hits.length + ' results'
                    : hits.length === 1
                      ? '1 result'
                      : hits.length + ' results'}
                </p>
                <ul className="search-results">
                  {hits.map((hit, index) => {
                    const head = (
                      <span className="search-result-top">
                        <span className="search-result-kind">{KIND_LABELS[hit.kind]}</span>
                        {hit.day !== null && (
                          <span className="caption">{dayLabel(hit.day) + (hit.day.slice(0, 4) === year ? '' : ' ' + hit.day.slice(0, 4))}</span>
                        )}
                      </span>
                    );
                    const body = (
                      <span className="search-result-text">
                        {snippet(hit.text, terms).map((piece, at) => (piece.match ? <mark key={at}>{piece.text}</mark> : piece.text))}
                      </span>
                    );
                    const address = addresses[index];
                    return (
                      <li key={hit.kind + ':' + hit.id}>
                        {address === null ? (
                          <div className="search-result">
                            {head}
                            {body}
                          </div>
                        ) : (
                          <Link className="search-result is-link" href={address}>
                            {head}
                            {body}
                          </Link>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </div>
        </article>
      </div>
    </section>
  );
}
