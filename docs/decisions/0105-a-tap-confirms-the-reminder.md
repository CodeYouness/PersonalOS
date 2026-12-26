# 0105. A tap confirms the reminder

- **Status** accepted
- **Date** 2026-12-26
- **Amends** [0102](0102-a-job-waits-for-the-network.md) ("a reminder can come twice")
- **Builds on** [0103](0103-the-check-in-is-answered-by-tapping-in-the-chat.md), [0068](0068-the-evening-reminder-and-its-reply.md)

## Context

The first evening with buttons, the Mac was on battery with its lid closed,
awake for under a minute every five to nine. The reminder arrived, but the
answer to its send did not, so the job held it for lost. Two habits were
tapped on it; eight minutes later a second reminder came, and the run ended
as failed. With no message id kept, a reply to either message would have
been filed as a capture, not as the day's open answer.

## Decision

- **A tap proves its message arrived.** A tap on today's check-in, under a
  message no run knows, records an `ok` run of `evening-reminder`, started by
  `telegram`, with the day and the message id.
- **The reminder asks the run log after each failed send and before each
  try**, and stops as `already-sent` when the day has its reminder.
- **Only for today.** The next slot is measured from the newest run, so a tap
  on an older message must not cost tonight its reminder.

## Alternatives considered

- **Never retrying a send that timed out.** A reminder that did not arrive
  would then be missing, which is worse than one repeated.
- **Remembering the tap in memory.** A restart forgets it, and a reply needs
  the message id days later.

## Consequences

- A reminder that arrived unconfirmed and was not tapped can still come twice.
- A tap is answered only while the Mac is awake. Telegram keeps it, and the
  message moves on at the next wake; no code here changes that.
