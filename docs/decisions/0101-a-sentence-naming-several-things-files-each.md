# 0101. A sentence naming several things files each

- **Status** accepted
- **Date** 2026-12-25
- **Builds on** [0037](0037-jarvis-the-check-in-is-the-product.md), [0013](0013-a-capture-can-be-corrected-after-filing.md)

## Context

A capture had one destination and one record. "Buy the present, write to
Anna and post the parcel" filed the first and left the other two in the
capture's text, where nothing reads them as something to do. ADR 0037 had
already said a capture is a list of actions; the list was always of one.

## Decision

- **The classifier may name more things to do or to achieve** (`more`): at
  most `limits.captureMoreMax`, each a `task`, `people` or `goals` with a
  title and, for a task, a day ahead. Each is checked alone: a bad one is
  dropped, never the capture.
- **Each is its own action and record**, with an `about` link from the
  capture. `destination` stays the first thing's.
- **Money, meals, weights and appointments stay one to a sentence.** They
  carry figures and times, and a wrong extra one is worse than a missing one.
- **A correction acts on the whole capture**: Undo, Refile and Delete retract
  every record, and one touched since locks Undo and Refile. A single one is
  undone from its own action or deleted on its screen.
- **A person is read from each thing's own title** when there are several, so
  a name in one is not linked to all.
- **With no model it is one record**, the whole sentence: nothing reliable
  splits a sentence by rules.

## Consequences

- The receipt and the Telegram reply say how many things were filed.
- `classifyMaxTokens` doubles to 1024, a ceiling and not a cost.
- `npm run eval:classify` scores the count of other things.
