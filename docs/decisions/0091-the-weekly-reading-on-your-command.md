# 0091. The weekly reading: on your command, on the strong model, kept item by item

- **Status** accepted
- **Date** 2026-12-05
- **Implements** [0037](0037-jarvis-the-check-in-is-the-product.md)
  ("the coach"; "what it writes is an observation you keep or discard"),
  stage 6

## Context

ADR 0037 asks for a coach that pushes only on commitments you made, cites
your data for every claim, compares with the number of days and says a
change caused something only about a declared experiment. Experiments (ADR
0089) and if-then commitments (ADR 0090) now exist. The prompt was written
and scored first as an eval: on 8 invented weeks, Sonnet 5.5 kept every rule
8 of 8 times over three runs, Haiku 5.5 on 5 to 7, at about $0.007 and
$0.0004 a reading.

## Decision

- **On your command only**: a button on the Review screen, for the week on
  screen. Never on a page load (rule 3), never on a schedule (ADR 0037: the
  strong model runs only when you ask).
- **On Sonnet 5.5** (`ANTHROPIC_MODEL_COACH`). A reading is once a week and
  costs about a cent; the rules matter more than the price.
- **Given figures, not the journal**: the week and the week before from the
  Review screen's own `weekFigures`, each labelled with the days it covers;
  the if-thens due; the experiments touching the week, under short refs
  (`commitment:1`) mapped back to their records.
- **Checked twice**: an item citing anything it was not given, or breaking
  one of the coach's rules -- one implementation, `lib/coach/rules.js`,
  shared with the eval -- is dropped and the screen says how many; a reply
  cut off at the ceiling is a failure to retry, never a reading.
- **Kept item by item.** Nothing a reading writes is stored until you keep
  it. A new record, `insights` (schema 30) -- not `observation`, which is a
  balance's -- holds what you kept, and what you discarded so it is not said
  again; both go back to the model with the next reading of that week.
- **Every reading is a run** in the run log: `weekly-reading`, started by
  you, engine `strong-model` (a new value of `RUN_ENGINES`), with its model
  and tokens, so its cost shows on the Jarvis screen.
- **The prompt moved** from `scripts/eval-coach/` to `lib/coach/prompt.js`;
  the eval imports it, so it scores the prompt the reading sends.

## Alternatives considered

- **Haiku by default.** Twenty times cheaper, and it broke the rules on one
  week in four in its eval: a reproach or a cause with no experiment is the
  thing the coach exists not to say.
- **A scheduled Sunday reading.** ADR 0037 keeps the strong model off
  schedules; a scheduled reading would need a metered key for one skill.
- **Store the whole reading.** It would keep model text you never chose to
  keep, against ADR 0037.

## Consequences

- The eval and the product cannot drift: a prompt change is scored by
  `npm run eval:classify -- --suite coach` before it ships.
- A discarded item's text is stored, never shown: the price of "it does not
  come back".
