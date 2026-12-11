# 0098. A challenge is an experiment measured by habits

- **Status** accepted
- **Date** 2026-12-11
- **Builds on** [0089](0089-an-experiment-is-declared-before-it-runs.md),
  [0037](0037-jarvis-the-check-in-is-the-product.md)

## Context

You want to run a "30-day challenge": five things, every day, for thirty
days -- no phone in the first hour, in bed eight hours before the alarm, an
hour of focused work, ten pages of non-fiction, thirty minutes of movement.
Each of the five is already something the system knows how to hold: a
habit, ticked in the check-in, with its rate, its skip reasons and its
streak. What it did not have is the frame: a fixed stretch with a first and
a last day, read as one thing ("day 12 of 30, 9 full days"), and a verdict
at the end. That frame is exactly an experiment (ADR 0089).

## Decision

- **A challenge is an experiment with habits**, not a new record. The
  experiment brings the stretch, the one-at-a-time rule, the review that
  closes it with a verdict, and the coach's right to cite it as a cause.
  The habits bring the daily values.
- **A new link relation, `measured_by`**, experiment → habit, in
  `LINK_RELS`. Chosen when the experiment is declared (`habitIds` on
  `declareExperiment`), written in the same serialised write, and only
  then: `createLink` refuses it, as it refuses `protects` (ADR 0090). Each
  habit must exist and be kept on the first day; at most
  `limits.experimentHabitsMax`.
- **The reading is derived** (`challengeReading` in
  `lib/domain/derive/experiments.js`, rule 6): a day is full when every
  habit of the challenge scheduled that day was kept against that day's
  target, a paused habit leaving the day; the run counts full days in a row
  up to today, today counted once full and never held against while it is
  going; each habit gives its days kept of its days scheduled (`habitRate`).
- **Today shows it** under the check-in while it runs or waits for its
  review: its day, its full days and run, one cell per day, each habit with
  whether it is done today. The habits are still ticked where they always
  are, in the check-in; Today only reads them back. No model, no
  integration (rule 3).

## Alternatives considered

- **A new `challenges` record.** It would need a stretch, a status and a
  review -- every field an experiment has -- and a second "one at a time"
  rule that disagrees with the first the day both run.
- **A goal with habits linked `belongs_to`.** A goal has no fixed stretch
  and never expires (ADR 0021); a challenge is defined by its thirty days.
- **The habits named in the experiment's `measure`.** Free text: nothing
  could be read from it, and a habit renamed would silently fall out.

## Consequences

- The five habits are ordinary habits and count everywhere a habit counts:
  Home's tile, the streak, the Review screen's heatmap. When the challenge
  ends they can be archived or kept.
- Changing a challenge's habits after it is declared is not possible: it
  is a declaration made before it runs, like its first day. Delete it and
  declare it again while it has not started.
