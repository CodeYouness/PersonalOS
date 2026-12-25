# 0104. The check-in asks less

- **Status** accepted
- **Date** 2026-12-25
- **Amends** [0037](0037-jarvis-the-check-in-is-the-product.md) (the check-in's questions)

## Context

The check-in grew with every habit added, and a day counts as filled only
when everything is answered. Energy mostly repeated the mood given beside it.
And after some days away, the first thing the panel said was that yesterday
was missing.

## Decision

- **Energy is optional.** It is still asked, after mood, and never holds the
  day open: not in "left", the week strip, the progress bar or the evening
  reminder. One rule, `isRequired` (`lib/domain/derive/checkin.js`), answers
  this everywhere.
- **Coming back starts from today.** Yesterday's banner is not shown when
  neither yesterday nor the day before says anything. Both stay in the strip.

## Alternatives considered

- **Removing energy.** A running experiment may be watching it, and the
  question context and the weekly reading use it.
- **Archiving habits that say the same thing.** Yours to do in the app; a
  habit is never dropped by the code.

## Consequences

- Past days that lacked only energy now read as filled. The strip is derived,
  so nothing was rewritten.
- An energy average may rest on fewer days; it already says how many.
