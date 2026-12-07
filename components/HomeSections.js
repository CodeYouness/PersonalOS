import Link from 'next/link';

import FinanceWorthChart from '@/components/FinanceWorthChart.js';
import OpenCaptureLog from '@/components/OpenCaptureLog.js';
import { ageTitle, dayLabel, formatEuro, formatMoneyChange, formatPercentChange, monthLabel, percent, shortDate, slippedLabel } from '@/components/format.js';

/**
 * Home's sections under the check-in (ADR 0040, 0074): what needs you, the
 * commitments, what is worth noting, and four tiles. Presentational: the page reads the store
 * and derives (`lib/domain/derive/home.js`), these only draw what they are
 * handed -- so a check-in answer, which refreshes the route, redraws them
 * from the server, never from state kept here.
 *
 * A section exists only when it has something to say: "Needs you" says one
 * calm line when nothing does, "Worth noting" is absent when nothing differs.
 * Rows are plain; the state colour is only for an overdue task.
 */

/**
 * @param {{ needs: import('@/lib/domain/derive/home.js').NeedsYou }} props
 */
export function NeedsYou({ needs }) {
  return (
    <section className="home-section span-12" aria-labelledby="home-needs">
      <h2 id="home-needs" className="subhead">Needs you</h2>
      {needs.empty ? (
        <p className="home-calm">Nothing needs you right now.</p>
      ) : (
        <ul className="home-rows">
          {needs.appointments.map((appointment) => (
            <li key={appointment.id}>
              <div className="home-row">
                <span className="home-row-lead num">{appointment.startTime}</span>
                <span className="home-row-text">{appointment.title}</span>
              </div>
            </li>
          ))}
          {needs.tasks.map(({ task, overdueDays, href }) => (
            <li key={task.id}>
              <Link className="home-row" href={href} scroll={false}>
                <span className={'home-row-lead' + (overdueDays > 0 ? ' is-overdue' : '')}>
                  {overdueDays > 0 ? 'Overdue ' + overdueDays + 'd' : 'Today'}
                </span>
                <span className="home-row-text">{task.title}</span>
              </Link>
            </li>
          ))}
          {needs.moreTasks !== null && (
            <li>
              <Link className="home-row" href={needs.moreTasks.href}>
                <span className="home-row-lead" />
                <span className="home-row-text">
                  And {needs.moreTasks.count} more {needs.moreTasks.count === 1 ? 'task' : 'tasks'}
                </span>
              </Link>
            </li>
          )}
          {needs.unclassified > 0 && (
            <li>
              <OpenCaptureLog className="home-row">
                <span className="home-row-lead num">{needs.unclassified}</span>
                <span className="home-row-text">
                  {needs.unclassified === 1 ? 'Capture not filed yet' : 'Captures not filed yet'}
                </span>
              </OpenCaptureLog>
            </li>
          )}
          {needs.moves !== null && (
            <li>
              <Link className="home-row" href={needs.moves.href}>
                <span className={'home-row-lead' + (needs.moves.fixes > 0 ? ' is-overdue' : '')}>On the Mac</span>
                <span className="home-row-text">
                  {needs.moves.count === 1 ? '1 thing only you can do' : needs.moves.count + ' things only you can do'}
                  {needs.moves.fixes > 0 ? ', ' + (needs.moves.fixes === 1 ? '1 broken' : needs.moves.fixes + ' broken') : ''}
                </span>
              </Link>
            </li>
          )}
          {needs.review !== null && (
            <li>
              <Link className="home-row" href={needs.review.href}>
                <span className="home-row-lead">Review</span>
                <span className="home-row-text">
                  {needs.review.started ? 'Last week’s review is not finished' : 'Last week is not reviewed yet'}
                </span>
              </Link>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

/**
 * Commitments (ADR 0074): every open task, what the CRM board held, in
 * groups by when it is owed. Each group is a fold, its name and count the
 * summary; Overdue and Today start folded, since Needs you lists them above.
 * A row opens the task's panel over the page (`/?task=<id>`), keeping the
 * scroll; the selected row is marked. Absent when nothing is owed: Needs you
 * already says the calm line.
 *
 * @param {{
 *   groups: import('@/lib/domain/derive/home.js').CommitmentGroup[],
 *   selectedId?: string | null,
 * }} props
 */
export function Commitments({ groups, selectedId = null }) {
  if (groups.length === 0) return null;
  return (
    <section id="commitments" className="home-section span-12" aria-labelledby="home-commitments">
      <h2 id="home-commitments" className="subhead">Commitments</h2>
      {groups.map((group) => (
        <details
          key={group.band}
          className="home-fold"
          open={group.open || group.rows.some((row) => row.task.id === selectedId) || undefined}
        >
          <summary>
            <span className={'home-fold-name' + (group.band === 'overdue' ? ' is-overdue' : '')}>{group.label}</span>
            <span className="home-fold-count num">{group.rows.length}</span>
          </summary>
          <ul className="home-rows">
            {group.rows.map(({ task, person, age, overdueDays, promised, href }) => (
              <li key={task.id}>
                <Link
                  className={'home-row' + (task.id === selectedId ? ' is-selected' : '')}
                  href={href}
                  scroll={false}
                  aria-current={task.id === selectedId ? 'true' : undefined}
                >
                  <span className={'home-row-lead num' + (overdueDays > 0 ? ' is-overdue' : '')} title={ageTitle(age)}>
                    {overdueDays > 0 ? overdueDays + 'd late' : promised !== null ? dayLabel(promised) : age + 'd'}
                  </span>
                  <span className="home-row-text">{task.title}</span>
                  {person !== null && <span className="home-row-meta">{person.name}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      ))}
    </section>
  );
}

/**
 * Absent when there is nothing worth a sentence.
 *
 * @param {{ notes: import('@/lib/domain/derive/home.js').Note[] }} props
 */
export function WorthNoting({ notes }) {
  if (notes.length === 0) return null;
  return (
    <section className="home-section span-12" aria-labelledby="home-notes">
      <h2 id="home-notes" className="subhead">Worth noting</h2>
      <ul className="home-rows">
        {notes.map((note) => (
          <li key={note.kind + (note.kind === 'missed' ? ':' + note.label : note.kind === 'commitment' ? ':' + note.id : '')}>
            <Link className="home-row" href={note.href}>
              <span className="home-row-text">{noteSentence(note)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * One sentence per note, each with its number and what it is compared with:
 * descriptive, no cause, no verdict (ADR 0037).
 *
 * @param {import('@/lib/domain/derive/home.js').Note} note
 * @returns {string}
 */
export function noteSentence(note) {
  switch (note.kind) {
    case 'lever':
      return 'This week’s lever: ' + note.lever;
    case 'commitment':
      return (
        note.goal + ' slipped' + (note.slipped === null ? ' past its target date' : ' (' + slippedLabel(note.slipped, /** @type {'week' | 'month'} */ (note.horizon)) + ')') +
        '. You said: if ' + note.when + ', then ' + note.action + '.'
      );
    case 'missed':
      return note.label + ' not kept on its last ' + note.days + ' scheduled days.';
    case 'kept':
      return (
        'Habits kept ' + note.week.kept + ' of ' + note.week.scheduled + ' times this week (' +
        percent(/** @type {number} */ (note.week.rate)) + '), against ' +
        percent(/** @type {number} */ (note.baseline.rate)) + ' over the four weeks before.'
      );
    case 'spending':
      return (
        'Last week’s spending was ' + formatEuro(note.total) + ', ' + percent(Math.abs(note.ratio)) + ' ' +
        (note.ratio > 0 ? 'more' : 'less') + ' than the ' + formatEuro(note.mean) + ' a week of the ' +
        note.weeks + ' weeks before.'
      );
    case 'net-worth':
      return (
        'Net worth is ' + (note.change > 0 ? 'up ' : 'down ') + formatEuro(Math.abs(note.change)) + ' (' +
        formatPercentChange(note.ratio) + ') over 30 days.'
      );
  }
}

/**
 * Four tiles, two by two on a phone and in one row on a desktop: one number,
 * one label, the whole tile the link. Under them, the whole row wide, the
 * money tile's reading goes on (ADR 0048): the net worth line over all
 * tracked time, compact, from the derivation the Finances screen draws --
 * the whole of it a link to Money. Under the tiles rather than inside the
 * money one: a line needs width, and at 390px a tile is about 175px wide, while
 * the row is the column's whole width and leaves the two by two as it was.
 * Absent while there is no net worth to draw.
 *
 * @param {{
 *   tiles: import('@/lib/domain/derive/home.js').HomeTiles,
 *   today: string,
 *   worth?: ReturnType<typeof import('@/lib/domain/derive/finance.js').worthChart> | null,
 * }} props
 */
export function HomeTiles({ tiles, today, worth = null }) {
  const { habits, money, goals, journal } = tiles;
  const rows = [
    {
      key: 'habits',
      href: habits.href,
      value: habits.active === 0 ? 'None' : habits.rate === null ? '—' : percent(habits.rate),
      label: habits.active === 0 ? 'No habits yet' : 'Habits kept this week',
    },
    {
      key: 'money',
      href: money.href,
      value: money.netWorth === null ? '—' : formatEuro(money.netWorth),
      label:
        money.netWorth === null
          ? 'No balance yet'
          : money.change30 === null
            ? 'Net worth'
            : 'Net worth · ' + formatMoneyChange(money.change30) + ' in 30 days',
    },
    {
      key: 'goals',
      href: goals.href,
      value: String(goals.open),
      label: goals.open === 1 ? 'Open goal' : 'Open goals',
    },
    {
      key: 'journal',
      href: journal.href,
      value: journal.thisWeek > 0 || journal.last === null ? String(journal.thisWeek) : shortDate(journal.last, today),
      label:
        journal.thisWeek > 0
          ? journal.thisWeek === 1 ? 'Journal entry this week' : 'Journal entries this week'
          : journal.last === null ? 'No journal entry yet' : 'Last journal entry',
    },
  ];
  return (
    <nav className="home-tiles span-12" aria-label="At a glance">
      {rows.map((tile) => (
        <Link key={tile.key} className="home-tile" href={tile.href} data-tile={tile.key}>
          <span className="home-tile-value num">{tile.value}</span>
          <span className="home-tile-label">{tile.label}</span>
        </Link>
      ))}
      {worth !== null && <HomeWorth chart={worth} today={today} href={tiles.money.href} />}
    </nav>
  );
}

/**
 * The net worth line under the tiles: what it covers and its change in one
 * sentence -- the link's name -- above the chart, which is silent to a
 * screen reader.
 *
 * @param {{
 *   chart: ReturnType<typeof import('@/lib/domain/derive/finance.js').worthChart>,
 *   today: string,
 *   href: string,
 * }} props
 */
function HomeWorth({ chart, today, href }) {
  const { line } = chart;
  if (line.first === null || line.first.asOf === null) return null;
  return (
    <Link className="home-tile home-worth" href={href} data-tile="worth">
      <span className="home-tile-label">
        {line.change === null ? (
          'Net worth since ' + monthLabel(line.first.month)
        ) : (
          <>
            Net worth <span className="num">{formatMoneyChange(line.change)}</span> since {shortDate(line.first.asOf, today)}
          </>
        )}
      </span>
      <FinanceWorthChart chart={chart} todayKey={today} compact />
    </Link>
  );
}
