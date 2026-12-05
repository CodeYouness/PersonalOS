# 0089. An experiment is declared before it runs, one at a time

- **Status** accepted
- **Date** 2026-12-05
- **Implements** [0037](0037-jarvis-the-check-in-is-the-product.md)
  ("it says 'causes' only about an experiment you declared"), stage 6

## Context

ADR 0037 lets the coach say that a change did something only about an
experiment you declared. That rule is only as strong as the record behind
it. If an experiment could be named after the fact, any good fortnight could
be called one, and the coach would cite it as a cause. If two could run at
once, neither could say which change did what.

## Decision

- **A new record, `experiments`** (schema 28): `change`, `measure`, `from`,
  `to`, `closedOn`, `verdict`, `note`. Where it stands -- planned, running,
  due for a review, closed -- is derived from its days and today, never
  stored.
- **Declared before it runs.** The first day is today or later, at most 14
  days ahead; the stretch is 3 to 90 days, both ends counted. A started
  experiment keeps its first day; its last day may move, never before today.
- **One at a time.** No day is shared with another experiment; a closed one
  holds the days it actually ran. The store refuses the overlap inside its
  serialised write.
- **A review closes it**, on the Review screen, with a closed verdict
  (`EXPERIMENT_VERDICTS`: keep, drop, not clear) and an optional note.
  Closing before the last day ends it early. Once closed, the change and the
  days are history; the verdict and the note stay correctable.
- **Events**: `experiment.declared` and `experiment.closed`, the latter with
  its verdict.

## Alternatives considered

- **An experiment as a goal or a habit with a flag.** A goal has no fixed
  stretch and never expires (ADR 0021); a habit has no end and no verdict.
  Either would need the fields an experiment has and rules neither follows.
- **Allowing a past start.** Convenient when you forgot to declare it, and
  exactly the hole the coach's rule exists to close.
- **Several at once.** Real life runs several changes; a reading of them
  could not separate their effects, so the system would have to stay silent
  about all of them. One at a time keeps the claim honest.

## Consequences

- The weekly reading can be given the experiments as the only refs it may
  cite for a cause, with their days, and compare the days inside with the
  days outside.
- An experiment you forgot to declare is lost as evidence. Declare the next
  one before it starts.
