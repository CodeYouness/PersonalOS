# 0090. An if-then commitment comes back when its goal slips

- **Status** accepted
- **Date** 2026-12-05
- **Implements** [0037](0037-jarvis-the-check-in-is-the-product.md)
  ("Jarvis pushes on commitments you made"), stage 6

## Context

ADR 0037's coach pushes on commitments you made, and only on those. The
glossary defines a commitment as "if this happens, then I do that", usually
on a goal, shown again when what it protects slips -- a plan never shown
again does nothing. Nothing stored one: the word "Commitments" on Today
names the open tasks (ADR 0074), which are something else.

## Decision

- **A new record, `commitments`** (schema 29): `when` (the "if"), `action`
  (the "then"), `droppedOn`. On screen it is an **if–then**, never a
  "commitment", so Today's list keeps its word.
- **On a goal, through a link.** A new link relation, `protects`, from the
  commitment to its goal (rule 5), made in the same write as the commitment
  and refused by hand. The goal must exist and be open; deleting it deletes
  its commitments.
- **It comes back when the goal slips**: past the period its horizon set or
  its target date, while the goal is open and the commitment not dropped.
  Derived (`commitmentsDue`), never stored. Home's "Worth noting" says it
  after the lever, citing the goal and the promise in your words.
- **Dropped, not completed.** Nothing completes a commitment; one that no
  longer holds is dropped once, stays listed on its goal and never comes
  back.

## Alternatives considered

- **A field on the goal.** One promise per goal, and against rule 5.
- **On a habit too.** A habit's missed run is already a note on Home; the
  glossary puts commitments on goals. A habit can join through the same link
  when a real use asks for it.
- **A task.** A task is completed and has a band; a commitment is neither.

## Consequences

- The weekly reading can be given the commitments due as the only things it
  may push on.
- A goal with no slip never shows its if–then again: it is a plan for when
  things go wrong, not a reminder.
