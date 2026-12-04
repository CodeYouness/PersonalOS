# 0075. Finances is the Money place

- **Status** accepted
- **Date** 2026-12-04
- **Amends** [0037](0037-jarvis-the-check-in-is-the-product.md) (the five places)

## Context

ADR 0037 names five places: Today, Journal, Review, Money, Jarvis. The money
screen was built long before as Finances, at `/finances`, and Home's tile
already says Money. One place with two names is a word to translate every
time.

## Decision

- **The screen is Money**, at `/money`, named Money in the nav. Nothing on
  it changes: the same cards, the same parameters, the same figures.
- **`/finances` redirects to `/money` with every parameter kept**, so an
  answer's citation or a bookmark saved before lands on the same view.
- The code keeps its finance names (`financesAddress`, `FinanceTransactions`,
  `#screen-finances`): they name the domain, not the place, and a rename
  would only churn a large, stable part of the code.

## Consequences

- Every address the app builds points at `/money`; only old ones pass
  through the redirect.
- Do not add a second money screen under another name: Money is the one
  reading of money, as Finances was.
