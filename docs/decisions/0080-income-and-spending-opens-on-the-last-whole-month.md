# 0080. Income & spending opens on the last whole month

- **Status** accepted
- **Date** 2026-12-05
- **Amends** #137 (the month read when the address names none)

## Context

Money with no `?month=` read today's month. Early in a month that month has
a few days of movements and the statements are not imported yet, so the
figures the section opens on -- income, spending, the savings rate, the
circle -- say little, and the first thing to do every time was step back
one month.

## Decision

- With no month in the address, or one not on offer, Income & spending and
  the Transactions card read **the month before today's**
  (`openingMonth` in `lib/domain/derive/finance.js`), when it is on offer.
- When it is not -- nothing tracked before this month -- they read today's
  month, as before.
- Today's month stays on offer in the period's select and its stepper, and
  every link that names a month (a citation, an opened transaction) still
  opens that month.

## Alternatives considered

- **Today's month until the statements of the month before are imported.**
  It depends on knowing which imports are due; the rule above is simple and
  is right on almost every day.
- **A setting.** One user, one preference: a constant behaviour is enough.

## Consequences

- With `?period=year` and no month, the year read is the opening month's:
  in January that is the year just closed, which is also the last whole one.
- The question context is unchanged: its figures still name today's month
  and the year to date.
