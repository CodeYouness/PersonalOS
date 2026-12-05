# 0084. No open banking: the browser stays the way in

- **Status** accepted
- **Date** 2026-12-05
- **Amends** [0061](0061-a-banks-own-api-is-saved-by-the-browser-and-converted-by-a-script.md)
  ("open banking stays the next step for the banks")

## Context

Stage 2 listed open banking (PSD2) through an aggregator as the last piece
of Money. In December 2026 GoCardless Bank Account Data, the free personal
tier ADR 0061 had in mind, accepted no new sign-ups. Enable Banking offers a
restricted production mode limited to accounts you link yourself: it reaches
Mediolanum and Crédit Agricole Italia but not their credit cards, nor the
Bybit card, and needs an account with the aggregator, a key pair and a
consent renewed every 90 to 180 days per bank.

## Decision

**No open banking integration.** The owner chose to keep the
`fetch-statements` skill (ADR 0061) as the one way the banks' movements come
in: the browser, already signed in, saves the web apps' records, and
`data:convert-dump` and `data:import-statement` do the rest. Stage 2 is
complete without it.

## Consequences

- Movements arrive when the owner asks for a month, never on a schedule;
  nothing in PersonalOS holds a bank credential or a consent to renew.
- A bank's web app that changes its own API breaks its converter, and the
  fix is a converter change (ADR 0061), as before.
- Revisiting this is a new ADR, should a free aggregator for one's own
  accounts reach all the sources, cards included.
