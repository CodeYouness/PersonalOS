import HabitsHistory from '@/components/HabitsHistory.js';
import HabitsManager from '@/components/HabitsManager.js';
import HabitsSummary from '@/components/HabitsSummary.js';
import ReviewExperiments from '@/components/ReviewExperiments.js';
import ReviewFigures from '@/components/ReviewFigures.js';
import ReviewReading from '@/components/ReviewReading.js';
import ReviewWellbeing from '@/components/ReviewWellbeing.js';
import ReviewReread from '@/components/ReviewReread.js';
import ReviewWeekNav from '@/components/ReviewWeekNav.js';
import ReviewWrite from '@/components/ReviewWrite.js';
import { dayKeysEndingAt, shiftDayKey, today } from '@/lib/domain/dates.js';
import { HABITS_WINDOW_DAYS, historyRows, isActiveOn, STREAK_WINDOW_DAYS, streak, windowSummary } from '@/lib/domain/derive/habits.js';
import { CHALLENGE_BEFORE_DAYS, challengeSummary, experimentsForWeek } from '@/lib/domain/derive/experiments.js';
import { leverOf } from '@/lib/domain/derive/review.js';
import { wellbeingNow } from '@/lib/domain/derive/wellbeing.js';
import { BASELINE_WEEKS, weekFigures } from '@/lib/domain/derive/week.js';
import { resolveReviewWeek } from '@/lib/domain/review-week.js';
import {
  getCaptures,
  getDailyLogs,
  getExperimentsWithHabits,
  getInsights,
  getGoals,
  getJournalEntries,
  getProfile,
  getReview,
  getRefundPairs,
  getTasks,
  getTransactions,
  getWellbeingChecks,
} from '@/lib/store.js';

export const dynamic = 'force-dynamic';

/**
 * The Review screen (#239, spec #232): one week, Monday to Sunday, read top
 * to bottom as steps -- what happened (derived), the reread, the three
 * questions and the one lever (#240).
 *
 * `?week=<monday>` selects the week. With none, or a malformed, non-Monday or
 * future one, it opens on the week containing today on a Sunday and on the
 * week before on any other day (`resolveReviewWeek`). "Today" is today in
 * USER_TIMEZONE (rule 4).
 *
 * Under the week, the coach's reading of it (ADR 0091), on a button: the
 * items kept, and a new reading to keep or discard. Then the experiments (ADR 0089): every one still open and those
 * that ran in the week, closed here by a verdict, and the form to declare
 * the next.
 *
 * Then this month's wellbeing scale, the WHO-5 (ADR 0092): asked while the
 * month has no answers, its score once it has.
 *
 * Under them, the habits are read (ADR 0076, the five places of ADR
 * 0037: ticked in Today, read in Review): the summary strip, the list of
 * habits with their schedules, and the heatmap where a missed day takes its
 * reason -- the cards the Habits screen held, over the same windows, ending
 * today whatever week is selected. `/habits` redirects here (`#habits`).
 *
 * The page reads what is saved once and derives once; it calls no model and
 * no integration (rule 3). Writing happens in `ReviewWrite`, through the review route.
 *
 * @param {{ searchParams: Promise<{ week?: string | string[] }> }} props
 */
export default async function ReviewScreen({ searchParams }) {
  const { week: weekParam } = await searchParams;
  const todayKey = today();
  const week = resolveReviewWeek(weekParam, todayKey);

  const lastDay = shiftDayKey(week.from, 6);
  const streakStart = dayKeysEndingAt(STREAK_WINDOW_DAYS, todayKey)[0];
  const [profile, dailyLogs, tasks, goals, journalEntries, transactions, captures, review, previousReview, refunds, experiments, insights, wellbeingChecks] = await Promise.all([
    getProfile(),
    // The week before is read for the habits' "before" figure.
    getDailyLogs(shiftDayKey(week.from, -7), lastDay),
    getTasks(),
    getGoals(),
    getJournalEntries(week.from, lastDay),
    // The spending baseline reaches back BASELINE_WEEKS weeks.
    getTransactions({ from: shiftDayKey(week.from, -7 * BASELINE_WEEKS), to: lastDay }),
    getCaptures(),
    getReview('week', week.from),
    getReview('week', week.previous),
    // Over all the movements: a purchase can be months older than the week
    // its refund lands in (ADR 0055).
    getRefundPairs(),
    getExperimentsWithHabits(),
    getInsights({ week: week.from }),
    getWellbeingChecks(),
  ]);
  // Each experiment's habits by name (ADR 0098), and the habits a new one
  // may be measured by: those kept today.
  const habitLabel = new Map(profile.habits.map((habit) => [habit.id, habit.label]));
  /** @type {Record<string, string[]>} */
  const habitsOf = Object.fromEntries(
    experiments.map(({ experiment, habitIds }) => [experiment.id, habitIds.flatMap((id) => habitLabel.get(id) ?? [])])
  );
  const habitChoices = profile.habits
    .filter((habit) => isActiveOn(habit, todayKey))
    .map((habit) => ({ id: habit.id, label: habit.label }));
  const shownExperiments = experimentsForWeek(experiments.map(({ experiment }) => experiment), { from: week.from, to: lastDay });
  // What each challenge on screen has to say, over its days and the days
  // before it: read only when one has started.
  const shownIds = new Set(shownExperiments.map(({ id }) => id));
  const challenges = experiments.filter(
    ({ experiment, habitIds }) => shownIds.has(experiment.id) && habitIds.length > 0 && experiment.from <= todayKey
  );
  /** @type {Record<string, import('@/lib/domain/derive/experiments.js').ChallengeSummary>} */
  const summaries = {};
  if (challenges.length > 0) {
    const firstDay = challenges.map(({ experiment }) => experiment.from).sort()[0];
    const challengeLogs = await getDailyLogs(shiftDayKey(firstDay, -CHALLENGE_BEFORE_DAYS), todayKey);
    for (const { experiment, habitIds } of challenges) {
      const measuredBy = profile.habits.filter((habit) => habitIds.includes(habit.id));
      const summary = challengeSummary(experiment, measuredBy, challengeLogs, todayKey);
      if (summary !== null) summaries[experiment.id] = summary;
    }
  }
  const wellbeing = wellbeingNow(wellbeingChecks, todayKey);
  // The habits' windows end today, read once over the streak's longer one
  // and sliced, so the streak here is the number Home's would be.
  const streakLogs = await getDailyLogs(streakStart, todayKey);
  const windowLogs = streakLogs.slice(-HABITS_WINDOW_DAYS);
  // The lever the week before set: the one rule Home uses (`leverOf`), so a
  // draft or a blank lever is not shown here either.
  const previousLever = leverOf(previousReview);
  const figures = weekFigures({
    profile,
    dailyLogs,
    tasks,
    goals,
    journalEntries,
    transactions,
    refunds,
    captures,
    from: week.from,
    today: todayKey,
  });

  return (
    <section id="screen-review" className="screen is-active">
      <div className="screen-grid">
        <article id="card-review" className="card span-12" data-week={week.isCurrent ? 'now' : 'past'}>
          <div className="card-head">
            <span className="eyebrow">Review</span>
            {review !== null && review.completedAt !== null && <span className="badge badge-tag">Complete</span>}
            {week.isCurrent && <span className="badge badge-tag">So far</span>}
            <ReviewWeekNav week={week} />
          </div>
          <div className="card-body">
            <ReviewFigures figures={figures} />
            <ReviewReread entries={figures.journal.entries} />
            <ReviewWrite key={week.from} period="week" from={week.from} review={review} previousLever={previousLever} />
          </div>
        </article>
        <ReviewReading key={week.from} week={week.from} kept={insights.filter((insight) => insight.status === 'kept')} />
        <ReviewExperiments
          experiments={shownExperiments}
          habitsOf={habitsOf}
          summaries={summaries}
          habitChoices={habitChoices}
          todayKey={todayKey}
        />
        <ReviewWellbeing key={wellbeing.month + (wellbeing.current?.updatedAt ?? '')} {...wellbeing} />
        <h2 id="habits" className="subhead span-12 review-habits-head">Habits</h2>
        <HabitsSummary summary={windowSummary(profile.habits, windowLogs)} streakDays={streak(profile.habits, streakLogs, todayKey)} />
        <HabitsManager habits={profile.habits} todayKey={todayKey} />
        <HabitsHistory rows={historyRows(profile.habits, windowLogs)} todayKey={todayKey} />
      </div>
    </section>
  );
}
