import CheckinPanel from '@/components/CheckinPanel.js';
import HomeChallenge from '@/components/HomeChallenge.js';
import { Commitments, HomeTiles, NeedsYou, WorthNoting } from '@/components/HomeSections.js';
import Proposals from '@/components/Proposals.js';
import TaskDetail from '@/components/TaskDetail.js';
import { dayHeading, provenanceLabel } from '@/components/format.js';
import { pendingProposals, proposalNeedsAccount } from '@/lib/actions/registry.js';
import { env } from '@/lib/config/env.js';
import { shiftDayKey, toDayKey, weekDayKeys } from '@/lib/domain/dates.js';
import { financeOverview, isMovableAccount, worthChart } from '@/lib/domain/derive/finance.js';
import { commitmentsDue } from '@/lib/domain/derive/commitments.js';
import { challengeReading, experimentStatus, lastDayOf } from '@/lib/domain/derive/experiments.js';
import { commitments, homeClock, homeTiles, needsYou, worthNoting } from '@/lib/domain/derive/home.js';
import { refundPairs } from '@/lib/domain/derive/refunds.js';
import { promisedDay } from '@/lib/domain/derive/tasks.js';
import { lastWeekFrom, lastWeekReview } from '@/lib/domain/derive/review.js';
import { BASELINE_WEEKS, weekFigures } from '@/lib/domain/derive/week.js';
import {
  getAppointments,
  getCaptures,
  getCommitmentsWithGoals,
  getDailyLogs,
  getExperimentsWithHabits,
  getFinanceInputs,
  getGoals,
  getJournalEntries,
  getPeople,
  getPersonForTask,
  getProducingCapture,
  getProfile,
  getReview,
  getTask,
  getTasks,
} from '@/lib/store.js';
import { readYourMoves } from '@/lib/your-moves.js';
import { limits } from '@/personalos.config.js';

export const dynamic = 'force-dynamic';

/** How far back the Journal tile looks for the last entry. */
const JOURNAL_LOOKBACK_DAYS = 365;

/**
 * Home, the Today place (ADR 0037, 0040): built around what needs you, not
 * around cards to explore. Top to bottom, one readable column:
 *
 * 1. the check-in (ADR 0037), unchanged -- the one filled button here;
 *    then the challenge, while an experiment measured by habits runs
 *    (ADR 0098); then, while any wait, the proposals to accept or discard (ADR 0080);
 * 2. Needs you: today's appointments still to come, tasks overdue or due
 *    today, captures not filed, last week's review not done, what only you
 *    can do on the Mac (ADR 0096) -- or one calm
 *    line when nothing does; under it, Commitments (ADR 0074): every open
 *    task, what the CRM board held, in groups by when it is owed, each with
 *    who it is owed to;
 * 3. Worth noting: at most three sentences, only what differs from usual,
 *    absent otherwise;
 * 4. four tiles: habits, money, goals, journal -- and under them, as part of
 *    the money reading, the net worth line over all tracked time, the same
 *    derivation the Finances screen draws (worthChart, ADR 0048), absent
 *    while there is no net worth to draw.
 *
 * `?task=<id>` opens that task's panel as a drawer over the page (ADR 0074),
 * by id, so a capture landing a new task never moves the selection; an id
 * that no longer exists opens nothing.
 *
 * Everything is read once from the store and derived on each request
 * (`lib/domain/derive/home.js`): no model and no integration (rule 3,
 * tests/app/home-page-imports.test.js). A check-in answer refreshes the route,
 * so the sections follow what it filed. Today and the time are one instant in
 * USER_TIMEZONE (rule 4). `?checkin=` names the day the check-in shows.
 *
 * @param {{ searchParams: Promise<{ checkin?: string | string[], task?: string | string[] }> }} props
 */
export default async function Home({ searchParams }) {
  const { checkin, task: taskParam } = await searchParams;
  const { today, now } = homeClock(new Date(), env.timezone);
  const monday = weekDayKeys(today)[0];
  const lastMonday = lastWeekFrom(today);

  const [profile, dailyLogs, tasks, appointments, captures, goals, journalEntries, finance, lastReview, proposed, commitmentPairs, experiments] = await Promise.all([
    getProfile(),
    // The four weeks before this one: the habits' "usual", and the week
    // before last for weekFigures.
    getDailyLogs(shiftDayKey(monday, -7 * BASELINE_WEEKS), today),
    getTasks(),
    getAppointments(),
    getCaptures(),
    getGoals(),
    getJournalEntries(shiftDayKey(today, -JOURNAL_LOOKBACK_DAYS), today),
    getFinanceInputs(),
    getReview('week', lastMonday),
    pendingProposals(),
    getCommitmentsWithGoals(),
    getExperimentsWithHabits(),
  ]);
  // What only you can do on the Mac (ADR 0096): counted here, listed on Jarvis.
  const moves = await readYourMoves();
  // What was read and not made on its own (ADR 0080), oldest first.
  const proposals = await Promise.all(proposed.map(async (record) => ({
    id: record.id,
    text: record.text,
    from: (record.origin.type === 'capture' ? 'From a capture on ' : 'From your note on ') + dayHeading(record.day),
    // Money that named no account, with no default one: the row asks (ADR 0100).
    needsAccount: await proposalNeedsAccount(record),
  })));
  const accounts = finance.accounts.filter(isMovableAccount).map(({ id, name }) => ({ id, name }));

  const lastWeek = lastWeekReview(lastReview, today);
  const overview = financeOverview(finance, today);
  // Last week, whole: its spending against the weeks before it. The week in
  // progress is never compared with whole weeks.
  const lastWeekFigures = weekFigures({
    profile,
    dailyLogs,
    tasks,
    goals,
    journalEntries,
    transactions: finance.transactions,
    // A refund paired with its purchase reduces the purchase's spending (ADR 0055).
    refunds: refundPairs(finance.transactions, finance.refundLinks ?? []),
    captures,
    from: lastMonday,
    today,
    timezone: env.timezone,
  });

  const needs = needsYou({
    appointments,
    tasks,
    // The ones the capture log shows, so each one counted can be opened there.
    captures: captures.slice(0, limits.captureLogCount),
    lastWeek,
    today,
    now,
    moves,
  });
  const notes = worthNoting({
    habits: profile.habits,
    dailyLogs,
    today,
    lastWeek,
    spending: lastWeekFigures.spending,
    netWorth: overview.asOf === null ? null : { value: overview.netWorth, change30: overview.changes.days30 },
    // An if-then commitment comes back when its goal slips (ADR 0090).
    commitments: commitmentsDue(commitmentPairs, goals, today),
  });
  // Who each open task is owed to, read once: Commitments names them.
  /** @type {Map<string, import('@/lib/domain/types.js').Person | null>} */
  const owedTo = new Map(
    await Promise.all(
      tasks
        .filter((task) => task.completedAt === null)
        .map(async (task) => /** @type {const} */ ([task.id, await getPersonForTask(task.id)]))
    )
  );
  const owed = commitments({ tasks, personOf: (id) => owedTo.get(id) ?? null, today, timezone: env.timezone });
  const selected = typeof taskParam === 'string' ? await getTask(taskParam) : null;

  const challenge = await readChallenge(experiments, profile.habits, today);
  const tiles = homeTiles({ habits: profile.habits, dailyLogs, today, finance: overview, goals, journalEntries });

  return (
    <section id="screen-home" className="screen is-active">
      <div className="screen-grid">
        <CheckinPanel day={typeof checkin === 'string' ? checkin : undefined} />
        {challenge !== null && <HomeChallenge {...challenge} />}
        <Proposals proposals={proposals} accounts={accounts} />
        <NeedsYou needs={needs} />
        <Commitments groups={owed} selectedId={selected?.id ?? null} />
        <WorthNoting notes={notes} />
        <HomeTiles tiles={tiles} today={today} worth={worthChart(overview.history, today)} />
      </div>
      {selected !== null && (
        <TaskDetail
          key={selected.id}
          task={selected}
          promised={promisedDay(selected, today)}
          person={await getPersonForTask(selected.id)}
          people={await getPeople()}
          provenance={await provenanceFor(selected, today)}
          closeHref="/"
        />
      )}
    </section>
  );
}

/**
 * The challenge Today shows (ADR 0098): the experiment running, or ended and
 * waiting for its review, that is measured by habits -- read over its own
 * days, which may reach further back than the weeks Home reads. Null when
 * there is none. One at a time (ADR 0089), so the first found is the one.
 *
 * @param {{ experiment: import('@/lib/domain/types.js').Experiment, habitIds: string[] }[]} experiments
 * @param {import('@/lib/domain/types.js').Habit[]} habits every habit in the profile
 * @param {string} today
 */
async function readChallenge(experiments, habits, today) {
  const found = experiments.find(({ experiment, habitIds }) => {
    const status = experimentStatus(experiment, today);
    return habitIds.length > 0 && (status === 'running' || status === 'due');
  });
  if (found === undefined) return null;
  const { experiment, habitIds } = found;
  const measured = habitIds.flatMap((id) => habits.filter((habit) => habit.id === id));
  if (measured.length === 0) return null;
  const last = lastDayOf(experiment);
  const logs = await getDailyLogs(experiment.from, today < last ? today : last);
  return {
    change: experiment.change,
    reading: challengeReading(experiment, measured, logs, today),
    ended: experimentStatus(experiment, today) === 'due',
    lastDay: last,
  };
}

/**
 * Where a task came from, as its panel says it.
 *
 * @param {import('@/lib/domain/types.js').Task} task
 * @param {string} today
 */
async function provenanceFor(task, today) {
  const capture = await getProducingCapture(task.id);
  return provenanceLabel(
    { createdDayKey: toDayKey(new Date(task.createdAt), env.timezone), source: task.source, route: capture?.route ?? null },
    today
  );
}
