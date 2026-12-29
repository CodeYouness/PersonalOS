# 0108. A check and its write take one turn

- **Status** accepted
- **Date** 2026-12-29
- **Builds on** [0011](0011-writes-are-serialised-in-process.md)

## Context

ADR 0011 queues every write, so no write lands on a stale document. It does
not cover a check made above the write: "is this proposal still waiting?" then
"make it", or "is this event here already?" then "create it". Two callers that
start together both pass the check. Tried on the demo data: a proposal
accepted twice at once filed its expense twice, and the same calendar event
upserted twice at once made two appointments. A double tap, or the 07:00 sync
meeting one started by hand, is enough.

## Decision

- **`inTurn(key, work)`** in `lib/domain/in-turn.js` runs the work for one key
  after whatever was asked for that key before. Other keys do not wait.
- **An action is accepted, discarded or undone in its turn**, keyed by its id.
  The second caller reads the record after the first one marked it and is
  refused as `not-proposed` or `already-undone`, having written nothing.
- **An appointment or a transaction is upserted in its turn**, keyed by its
  origin, in the adapter.

## Alternatives considered

- **Moving each check into one adapter write.** Right for the upserts in
  principle, but accepting runs an action's own code, which makes several
  writes through the store; it does not fit in one.
- **A new `accepting` status on the record.** A crash between claiming and
  making would leave a proposal nobody can accept.

## Consequences

- In process only, as ADR 0011 is: a script writing while `serve` runs is
  still refused by its own rule, not by this.
- A proposal discarded by the undo of the note it was drawn from, at the
  moment it is accepted, is not covered: the two run under different ids.
