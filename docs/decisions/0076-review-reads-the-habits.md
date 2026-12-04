# 0076. Review reads the habits

- **Status** accepted
- **Date** 2026-12-04
- **Amends** [0037](0037-jarvis-the-check-in-is-the-product.md) (the five
  places: "habits are ticked in Today and read in Review"),
  [0040](0040-home-shows-what-needs-you.md)

## Context

ADR 0037 says habits are ticked in Today and read in Review. They are
ticked in the check-in, but they were still read on a Habits screen of their
own, a sixth place in the nav, while Review read the week's habits as one
figure.

## Decision

- **The Habits screen's three cards move to Review**, under the week, after
  a "Habits" heading (`/review#habits`): the summary strip, the list of
  habits with their schedules (added, edited, archived there), and the
  heatmap where a missed day takes its reason. Same derivations, same
  windows, ending today whatever week is selected: they read the habits, the
  week card reads the week.
- **Habits left the nav; `/habits` redirects to `/review#habits`**, so every
  link to the habits -- Home's tile and notes, an answer's citation -- now
  points there (`habitsAddress`).
- No schema change, no new derivation; loading Review calls no model and no
  integration (rule 3).

## Alternatives considered

- **The list of habits under a Manage page.** There is no Manage page yet
  (Manage is a fold in Money); making one for a single card is a place of
  its own by another name.
- **Only the heatmap in Review.** The summary and the list are a few lines,
  and splitting them leaves the habits read in two places.

## Consequences

- Review is longer: the week first, then the habits. The heatmap's window
  does not follow the selected week; it is the last 30 days, as before.
- Do not bring back a Habits screen: a habit's day is answered in Today and
  read here.
