# 0092. The monthly wellbeing scale is the WHO-5, asked on the Review screen

- **Status** accepted
- **Date** 2026-12-05
- **Implements** [0037](0037-jarvis-the-check-in-is-the-product.md)
  ("a short validated wellbeing scale is asked once a month"), stage 6

## Context

Mood and energy are read every day, one tap each, on a scale of our own.
ADR 0037 adds a short, validated scale once a month, so the month can be
read against a measure that means the same to anyone.

## Decision

- **The WHO-5 Well-Being Index**: five statements about the last two weeks,
  each from "At no time" (0) to "All of the time" (5), scored as the raw sum
  times 4, 0 to 100. Short, validated in many languages, and free to use.
  Its wording and answers sit in `WELLBEING_SCALE`, as the WHO publishes
  them, and are never reworded.
- **A new record, `wellbeing`** (schema 31): a month and its five answers.
  One per month; answering again corrects it. The score is derived.
- **Asked on the Review screen**, not in the daily check-in: the check-in is
  a minute of closed taps every evening, and thirty answers a month of which
  one is six-way and comes once would slow it for the other twenty-nine
  days. The Review screen is where the month is looked back on. The card asks
  while the month has no answers and shows the score after.
- **Shown as it is**: no colour, no threshold, no message. A score is not a
  diagnosis, and the system is not a clinician.

## Alternatives considered

- **Our own questions.** Not validated: a number nobody else can read.
- **Longer scales** (WEMWBS, 14 items): better resolution, and a form, not
  a minute.
- **In the check-in, on the first of the month.** It could be added later as
  a question that points to the card, if the card is missed.

## Consequences

- Months without answers stay unknown, never zero.
- The coach's reading does not read the score yet; it can be given as a
  figure when a month's reading exists.
