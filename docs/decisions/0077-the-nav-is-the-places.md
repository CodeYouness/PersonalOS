# 0077. The nav is the places

- **Status** accepted
- **Date** 2026-12-04
- **Amends** [0037](0037-jarvis-the-check-in-is-the-product.md) (the five places)

## Context

ADR 0037 names five places: Today, Journal, Review, Money, Jarvis. After the
CRM (ADR 0074) and Habits (ADR 0076) left the nav, it still listed screens in
the mockup's order -- Goals, Journal, Nutrition & Health, Money, Review --
mixing the places with two screens that are not, and without Jarvis.

## Decision

- **The places come first, in ADR 0037's order**: Today is the brand (ADR
  0049), then Journal, Review, Money, Jarvis. Jarvis is shown disabled, "Not
  built yet", until its place exists, as the nav has always shown a screen
  not built.
- **After a hairline, the screens that are not places**: Goals, and
  Nutrition & Health. Their screens and addresses do not change; Goals is
  also reached from Home's tile and Review's figures, Nutrition from an
  answer's citation of a meal.
- No route, schema or derivation changes.

## Alternatives considered

- **Goals and Nutrition out of the nav entirely, under a Manage page.** There
  is no Manage page, and Nutrition would be reachable only from a citation:
  a screen you cannot find is a screen lost.
- **Goals inside Review.** Goals is a list with a panel and drag between
  groups; it is a screen of its own. Review already shows the goals that
  moved in its week.

## Consequences

- The nav reads as the product: four places and two extra screens.
- Calorie tracking stays frozen (ADR 0037); its place in the second group
  says so without hiding it.
