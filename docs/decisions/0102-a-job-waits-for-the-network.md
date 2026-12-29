# 0102. A job waits for the network

- **Status** accepted
- **Date** 2026-12-25
- **Builds on** [0099](0099-wealth-portfolios-are-balances-and-a-network-failure-is-retried.md), [0068](0068-the-evening-reminder-and-its-reply.md), [0062](0062-schedules-run-inside-the-one-writer-and-catch-up-on-wake.md)

## Context

A Mac that wakes up runs its missed slots at once, before the network is
back. The evening reminder and the calendar sync then failed within a
second, and a slot is tried once (ADR 0062), so that evening had no reminder.
The broker sync already tried again after such a failure (ADR 0099).

## Decision

- **One implementation, `lib/retry.js`**, used by the broker, the calendar
  and the reminder: two more tries, after 30 seconds and after two minutes,
  inside the same run. Only the last failure is recorded.
- **Only a failure to reach the other side is tried again.** An answer, even
  a refusal, is not: `isUnreachable` for Telegram, `CalendarUnreachableError`
  for a feed.
- **The reminder asks again before each try** whether the day is still today
  and its check-in still open.

## Alternatives considered

- **Leaving the slot owed after a failure.** Every failure would become a
  try a minute, and a run recorded for each.
- **A `needs: 'network'`** (ADR 0066). Being online is not the same as
  Telegram answering.

## Consequences

- A send that timed out may have arrived, so a reminder can come twice; not once it was
  tapped ([0105](0105-a-tap-confirms-the-reminder.md)).
- A network away for longer than the tries still loses that slot.
