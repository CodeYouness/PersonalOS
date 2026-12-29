# 0110. Reading is imported, and only reminds

- **Status** accepted
- **Date** 2026-12-29

## Context

Your e-reader already records when you read and for how long, through
Almanac. The check-in asks about reading from memory. Almanac knows time and
the book's file; it does not know pages, nor whether a book is non-fiction,
which is what the running challenge counts.

## Decision

- **A reading session is a record** (`readingSessions`, schema 33), matched by
  its origin, so the same file imported twice changes nothing.
- **The check-in shows the day's minutes and answers nothing with them.** No
  habit is ticked and no page count is filled in: you still answer.
- **It arrives as Almanac's own sessions file**, given to a card on the Jarvis
  screen, while the server runs. A session is known by its start and its
  book file's identifier.
- **No session is unknown, not zero**: nothing is shown, since the reader may
  not have sent its readings, or they were not imported yet.

## Alternatives considered

- **Ticking a reading habit from a session**, as time does (ADR 0039).
  Offered, and not chosen.
- **Turning minutes into pages.** An estimate stored as if it were counted,
  and it would count fiction towards a non-fiction challenge.

- **Calling Almanac on a schedule.** It documents no way in for another
  program, and says it may change or end; its download is what it offers.

## Consequences

- The minutes are as fresh as the last file you gave.
