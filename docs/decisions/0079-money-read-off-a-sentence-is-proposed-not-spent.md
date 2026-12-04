# 0079. Money read off a sentence is proposed, not spent

- **Status** accepted
- **Date** 2026-12-04
- **Builds on** [0037](0037-jarvis-the-check-in-is-the-product.md), [0026](0026-a-finance-capture-files-a-transaction.md)

## Context

ADR 0037 gave every action a risk class: reversible actions are made at
once, "the rest are proposals you accept". Proposals were never built. An
action the registry was asked for with `risk: 'proposal'` was refused.

Once the capture went through the registry, one write stood out. When the
small model reads money off a sentence ("caffè e cornetto al bar, 3,50" in
the check-in's note, "spent 18,40 at the supermarket" in the capture bar),
a transaction is written on the default account. Most accounts now have
statements (ADR 0041), and ADR 0037 says that for those accounts the
statements are the transactions. So a spoken expense can count the same
money twice in a month, and nothing undoes that unless you notice. The
first eval of the check-in reader (4 December 2026) also showed Haiku
leaving the category off an expense it read.

The user chose, of the options put to them, that **an expense the model
reads off a note or a capture is the first proposal**. Everything else stays
as it was: closed answers, habits, time and tasks are made at once and can
be undone from the receipt.

## Decision

**A proposal is an action record that has written nothing.** The registry
gains `proposeActions`. It checks a request as if it were going to make
it, so an unknown name or a refused param is still a rejected line. Then
it keeps the request as an action record with status `proposed`, its
params as they were asked, and no `recordRef`.

- `acceptProposal` checks the params again against the store as it is now
  (an account archived or a default unset since then refuses it, and it
  stays proposed). It then makes the action, and the record becomes `done`
  with the params it was made with and what it wrote. From then on it is an
  ordinary line that can be undone. A proposal drawn from a check-in note
  gets the `derived_from` link to the note when it is accepted (rule 7).
- `discardProposal` marks it `discarded`. Nothing was written, so nothing
  is undone. The line stays and says so.
- Undoing a note discards the proposals still waiting under it.
- Status moves are checked inside the adapter's write: `proposed` to `done`
  or `discarded`, and `done` to `undone`. Nothing else moves.

**Which requests are proposed is the caller's decision, not the
definition's.** The same `expense.record` is made at once when you file it
yourself, and proposed when the model read it off a note. The same
`capture.expense` is filed when the rules read the amount, and proposed when
the model did. The check-in proposes `expense.record` drawn from a note. The
capture proposes `capture.expense` when its route is `model`. The `risk`
field stays for an action that is never made at once, and none is yet.

**Where they wait.** On Home, under the check-in, "To accept" lists every
proposal waiting, oldest first, with where it was read and Accept and
Discard (`POST /api/actions/[id]/accept`, `/discard`). It is absent when
none waits. In the check-in, a proposal is a line under its note with the
same two buttons. A capture's receipt says "proposed, waiting for you on
Home", and Telegram adds that the expense is waiting to be confirmed on
Home. Reading Home calls no model (rule 3): the proposals are a store read.

## Alternatives considered

- **Keep proposals out of the store, as ADR 0027 does for a memory.** A
  memory proposal is shown on the screen where you asked for it, and you
  decide right there. An expense read from Telegram or the phone's Shortcut
  has no screen to wait on, so it has to survive until you open Home.
- **Mark the definition `risk: 'proposal'`.** That would make every expense
  a proposal, including one you entered yourself, which nobody asked for.
- **Propose only on accounts that have statements.** That is closer to the
  harm, but it needs the account resolved before deciding. The user's choice
  was simpler: all money the model reads.

## Consequences

- An action record can now be `proposed` or `discarded`. No schema change
  is needed: a stored record that was neither stays valid.
- A double accept racing another is guarded only when it marks the record,
  after its write. That is the same ponytail undo already carries (ADR 0011).
- To make another action a proposal, the caller lists it (for example
  `PROPOSED_FROM_A_NOTE` in `lib/checkin/day.js`). No new mechanism is
  needed.
- Do not make a proposal write anything before it is accepted. Do not let
  accepting skip the second check: what was true when it was read may not
  be true now.
