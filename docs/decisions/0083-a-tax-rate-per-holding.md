# 0083. A tax rate per holding

- **Status** accepted
- **Date** 2026-12-05
- **Amends** [0051](0051-what-the-holdings-earned.md) (after tax: 26% on
  every holding)

## Context

ADR 0051 showed each holding's profit after tax at Italy's 26% on capital
gains, for every holding, because a holding could not say it was anything
else. Government bonds -- BTP and the like -- are taxed at 12.5%, so for a
bond holding "after 26% tax" understates what is kept by more than half of
the tax. ADR 0051 named what would be needed: a field on the account, owned
by the user even on a synced account, from a closed list, and a migration.
Stage 2 of the roadmap lists it as missing.

## Decision

**Every account has a `taxClass`**, from the closed list `TAX_CLASSES` in
`personalos.config.js`: `standard` (`limits.financeCapitalGainsTaxPercent`,
26) or `government_bonds` (`limits.financeGovernmentBondTaxPercent`, 12.5).
A class rather than a typed percent: the rates are the law's, not the
user's, and a new one is a line in the config, never a free number. The
adapter refuses any class but `standard` on an account that is not an
investment -- checked against the kind as it will stand, so a kind change
meets it too. `createAccount` takes it, `standard` by default;
`updateAccount` and `PATCH /api/accounts/<id>` change it.

**Schema 27**: every account gains `taxClass: 'standard'`, the rate every
holding was taxed at, so no figure changes on migration; a class already
there is kept. The seed is at 27.

**It is the user's.** The Scalable sync and the DEGIRO import never write
it, so a synced holding keeps the class chosen for it.

**`investmentReturns`** reads each holding's rate (`taxPercentOf`): a
holding's row carries its `taxPercent` and its `afterTax` is net of it; the
total adds each holding's, as before. The returns' `taxPercent` is the one
rate every open holding shares, or null when they differ. The `taxPercent`
option is gone: nothing passed it.

**Where it shows.** A holding's panel, under its name, offers "Gain taxed
as" -- "Standard, 26%" or "Government bonds, 12.5%" -- saved when pressed.
Its position says "After 12.5% tax". The Investments fold says "After 26%
tax" while every holding shares a rate, otherwise "After tax ... each gain
taxed on its own, at its holding's rate"; the question context says the
same, naming the rates.

## Consequences

- A fund holding some government bonds is not split: the white-list share
  of a fund would need its composition, which no source gives. Such a fund
  stays `standard`, which overstates its tax a little.
- Dividends and coupons are still in no figure (ADR 0051).
