# 0099. Wealth portfolios are balances, and a network failure of `sc` is tried again

- **Status** accepted
- **Date** 2026-12-15
- **Builds on** [0031](0031-the-broker-sync-owns-its-holdings-trades.md), [0022](0022-net-worth-history-is-derived.md)

## Context

`sc` v1.4.0 added four things: `sc wealth portfolios` and `sc wealth
overview` (the managed Wealth portfolios, read-only, EUR, amounts as decimal
strings, rates as fractions, `null` when unavailable); `sc quotes` (up to 100
ISINs in one call); `sc broker performance-matrix` (monthly, quarterly and
yearly performance per security); and `refresh_retryable`, exit 30, when a
session refresh loses the network and keeps the stored session.

Before, a Wealth portfolio could not be read at all, so its value was
missing from net worth. And an exit 30 failed the weekly sync, leaving a
"Run the Scalable sync again" move for the user.

## Decision

- **A Wealth portfolio is an `investment` account valued by balance**, one
  per portfolio, keyed by the Wealth portfolio id in its origin, never
  adopted. Each run records the valuation as that day's balance, as the
  broker's cash already is. Its holdings are not read: Scalable manages
  them, `sc` does not expose them, and the value is what counts in net
  worth.
- **The returns `sc` reports are printed, not stored.** No account field
  holds a return, and adding one is a schema change for a figure the
  balance history already shows moving. If the time-weighted return is
  wanted on a screen, it gets its own decision.
- **`sc capabilities` decides whether Wealth is read.** An `sc` older than
  v1.4.0 gets a warning, never a failed sync, so the scheduled run keeps
  working until the CLI is updated.
- **Amounts in decimal strings are read digit by digit** (`decimalToCents`),
  rounded half up like `toCents`, never through a float.
- **An exit 30 reruns the whole read**, twice, after 30 s and 2 min. That is
  safe because the sync reads everything before it writes anything. Only the
  last failure is recorded; exit 20 still asks for a login and is not
  retried.
- **`sc broker performance-matrix` is not used.** A synced holding already
  has its trades and a price per month-end, and investmentReturns derives
  what it earned from them (rule 6: do not store what can be derived).
- **`sc quotes` is not used yet.** The prices part asks one `sc broker
  quote` per holding; batching it is a speed-up for when the holdings grow,
  not a change in what is known.

## Consequences

The first run after the update creates the Wealth accounts and takes a
backup, as any run that creates an account does. A Wealth portfolio's
history starts on that day: earlier values are not reachable through `sc`.
