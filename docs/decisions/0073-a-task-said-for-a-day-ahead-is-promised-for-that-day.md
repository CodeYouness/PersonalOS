# 0073. A task said for a day ahead is promised for that day

- **Status** accepted
- **Date** 2026-12-04

## Context

"Tomorrow I want to take the photos", said in the evening, was filed as a
task in the `today` band chosen on the day it was said. The word "tomorrow"
was lost: the next morning the task read as overdue, and the question "what
do I have to do tomorrow?" found nothing, because no task can say it is for
tomorrow.

A task has bands and no due date, on purpose: dated lists rot (domain.md,
ADR 0008). But `today` already is a promise about one day -- `bandSetOn` is
that day, and `overdue` is derived from it. What was missing is choosing
that day ahead of time.

## Decision

- **A `today` task may be chosen for a day ahead.** `bandSetOn` is the day
  the band was chosen *for*: the day of the choice, or, for a task said for a
  later day, that day. No new field, no migration.
- **Derived, as overdue is** (`lib/domain/derive/tasks.js`):
  `promisedDay(task, today)` is that day while it is still ahead, null
  otherwise. Until then the task is not due today and not late; it waits in
  the week column when its day is within six days, in later beyond. On its
  day it is a `today` task like any other; after it, overdue.
- **A capture keeps the day.** The classifier reads `date` for `task` and
  `people` too -- the model when there is one, the Italian day words the
  appointment rule already reads when there is not -- and keeps it only when
  it is after the day the sentence was said and within a year
  (`aheadDay`). `fileCaptureAsTask` files the task for it.
- **The question context says so**: such a task reads "promised for: <day>"
  in place of its band.
- **Choosing a band clears it**, as it restarts the clock for any task:
  `updateTask` with a band sets `bandSetOn` to today.

## Consequences

- Still no due date: there is no field to reschedule, and a promised day
  that passes turns into the same overdue every `today` task reaches.
- A sentence with a day and a time is still an appointment; one with a day
  only is a task for that day.
- No screen sets a day ahead yet: only a capture does. The board shows the
  day on the ticket and in the detail panel.
- Refile files a task with no day: it reads the sentence again only for a
  meal, a weight or money.
- Tasks filed before this keep the day they were said on.
