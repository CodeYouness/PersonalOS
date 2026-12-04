# 0079. Jarvis, first step: the place without a memory of questions

- **Status** accepted
- **Date** 2026-12-04
- **Amends** [0037](0037-jarvis-the-check-in-is-the-product.md) (the five places)

## Context

Jarvis is the fifth place of ADR 0037 and the only one with no screen. Its
parts exist elsewhere: questions are asked from the bar on every page and
answered in a panel that forgets them on close, and the run log -- what the
system did on its own -- sat under Manage at `/manage/runs`, reached from a
link inside Money. Keeping the questions and answers would need a record of
its own and a schema change to the user's data, hard to undo.

## Decision

- **`/jarvis` is a place in the nav** and holds the run log, unchanged:
  each schedule with its last run and when it is next due, then the runs.
  `/manage/runs` redirects there; Money's Manage links there.
- **Questions stay on the bar**, on every page. Their answers are **not kept
  yet**: the user chose to use the place before deciding what it remembers.
- No schema change; loading the place calls no model and no integration
  (rule 3).

## Alternatives considered

- **Keep every question and answer now** (schema 27). Deferred, not
  rejected: a schema change is decided after the place has been used, as ADR
  0037 asks of a product question.
- **A second ask box on the page.** Two boxes for one question is a choice
  with no difference.

## Consequences

- The proposals (stage 1) and the coach's observations (stage 6) land here
  when built.
- Saving answers, when decided, gets its own ADR and migration.
