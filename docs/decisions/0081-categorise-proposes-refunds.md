# 0081. Categorising proposes refunds, for the user to accept

- **Status** accepted
- **Date** 2026-12-05
- **Amends** [0043](0043-the-rest-is-categorised-after-a-review.md) (what is
  proposed), [0055](0055-a-refund-is-paired-with-its-purchase.md) ("not in
  this decision: pairing by itself")

## Context

ADR 0055 made a refund a `refund_of` link to its purchase, written only from
a movement's panel, one at a time. A refund left unpaired counts by its own
category, or as income when it has none -- the wrong number ADR 0055 was
written to fix. After an import of a few months, finding each refund by hand
is the slow part, and most of them are obvious: the same shop, money back
after money out, of at most what was paid. ADR 0055 left the door open:
`data:categorise` "could later propose pairs in its review file ... as it
proposes transfers, for the user to accept".

## Decision

**`data:categorise --review` proposes refunds**, after the transfers and
before the groups (`proposeRefunds` in `scripts/categorise/plan.js`):

- the refund is an **open** movement (ADR 0043) of money in on a cash
  account, not in a proposed transfer, not paired yet, with a merchant key
  that is not blank;
- the purchase has **the same merchant key**, is money out, not a transfer,
  in the same currency, dated at most `limits.financeRefundWindowDays` (90)
  before the refund and not after, with at least the refund's amount not
  refunded yet -- what is already paired and what this run proposes both
  counted, refunds taken oldest first. The purchase need not be open: it is
  often categorised already;
- the purchase that comes back **whole** first, then the **nearest day**. A
  tie at the top proposes nothing and is listed in the report: as with
  transfers, a doubt pairs nothing.

Same merchant only: the panel offers any purchase (ADR 0055) because a
person reads the list; a proposal nobody may read closely needs the
stronger evidence. The model proposes no pairs.

**The review file** gains a `refund` row: the merchant key, the two
descriptions, the amount back, the purchase's and the refund's days and
accounts, why ("all of it back" or "X back of Y not yet refunded", and how
many days after), the decision `refund` -- keep it or empty it -- and the
two ids, refund first. A proposed refund leaves its group; a rejected one
falls back to its key's group at apply, like a rejected transfer.

**`--apply`** checks each accepted row against the data as it is: the
refund still open and not paired, and the pair allowed by `pairRefusal`,
the store's own rule, with the pairs accepted earlier in the file counted.
A row that no longer holds is skipped with its reason, never blocking. With
`--write` the pairs are written first, by `pairRefund`, then the
categories, after the one backup. A paired refund is not open: it counts
through its purchase, so no later run proposes it a category. Both reports'
spending and income before and after read the pairs.

## Consequences

- The import → categorise → review flow now also fixes refunds: a refund of
  a shop is paired the first time it is reviewed, instead of counting as
  income until someone opens its panel.
- A refund whose bank writes it under another name (a processor, "RIMBORSO
  …") has another key and is not proposed; the panel still pairs it.
- A rejected refund row is proposed again on the next run, as a rejected
  transfer is.
