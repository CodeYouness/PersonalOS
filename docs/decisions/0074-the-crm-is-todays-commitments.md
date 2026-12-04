# 0074. The CRM is Today's Commitments

- **Status** accepted
- **Date** 2026-12-04
- **Amends** [0037](0037-jarvis-the-check-in-is-the-product.md) (the five
  places: "the CRM becomes a list of commitments in Today"),
  [0040](0040-home-shows-what-needs-you.md)

## Context

ADR 0037 made Today, Journal, Review, Money and Jarvis the five places and
said the CRM becomes a list of commitments in Today. Today was built (ADR
0040), but the tasks still lived on their own screen: a four-column board
with a By person view, one nav item, and the only place a task's panel
opened. Needs you already linked there for every task it listed, so a task
due today was read on Home and edited on another screen.

## Decision

- **Every open task is listed in Today**, in a Commitments section under
  Needs you (`commitments` in `lib/domain/derive/home.js`, over
  `commitmentGroups`, the board's columns renamed): Overdue, Today, This week,
  Later, by `displayBand`, each a fold with its count, an empty one left
  out, the section absent with nothing owed. A row says how late the task
  is, else the day it is promised for (ADR 0073), else how long it has
  waited; then its title and who it is owed to.
- **Nothing is listed twice by default.** Overdue and Today start folded,
  since Needs you lists them; when there are more than Needs you shows, its
  "and N more" lands on Commitments (`/#commitments`) and they start open.
- **A task opens as a drawer over Today** (`/?task=<id>`), from Needs you,
  Commitments, the Review screen and an answer's citation alike
  (`taskAddress`). It is the CRM's panel, unchanged but for the temperature,
  which is frozen (ADR 0037): kept, still ordering, no longer edited.
- **The CRM screen is gone.** Its nav item, its board and the By person
  view's screen are deleted; `personGroups` and the temperature field stay,
  frozen. `/crm` redirects -- `/crm?task=<id>` to that task's panel,
  anything else to `/#commitments` -- so an address saved before keeps
  landing. No schema change; loading Today still calls no model and no
  integration (rule 3).

## Alternatives considered

- **Commitments only, Needs you without tasks.** One place for every task,
  but Needs you would stop answering its one question -- what needs a
  gesture today -- for the thing that needs it most.
- **Keep `/crm` as a list screen.** It keeps a sixth place, which ADR 0037
  removed.

## Consequences

- An answer's citation of a task opens `/?task=<id>`; one saved before
  still works through the redirect.
- A long Commitments list makes Home long. Later starts folded for that
  reason; if This week grows long too, fold it rather than cap it, since a
  commitment out of sight is the one that is broken.
- "Commitments" here is a task in the sense of domain.md's Task ("a
  commitment, almost always owed to someone"), not the planned if-then
  Commitment of the coach (ADR 0037); that one gets its own name on screen.
- Do not bring back a board or a By person view on Home: who a task is owed
  to is on its row, and the views are frozen (ADR 0037).
