# 0078. The Journal finds a day again

- **Status** accepted
- **Date** 2026-12-04
- **Amends** [0037](0037-jarvis-the-check-in-is-the-product.md) (the five places)

## Context

The Journal shows one day at a time, with a step back, a step forward and a
date picker. It is a place to write; to reread, you had to know which day to
open, or step back day by day through empty ones. ADR 0037 makes the
Journal a place, and a place you return to has to let you find things.

## Decision

- **Beside the day, "Written lately"**: every day of the last
  `limits.journalRecentDays` (60) with at least one entry, newest first --
  its date, how many entries when more than one, and the first words of its
  earliest entry, cut at a whole word -- each a link to that day, the day
  open marked. With nothing in the window, one quiet line.
- **Derived** (`journalDays` in `lib/domain/derive/journal.js`) from the
  entries the store already holds; nothing stored, no model on load.

## Alternatives considered

- **Full-text search now.** It belongs to stage 5, with SQLite and FTS
  behind the same adapter (ADR 0037); a scan of the JSON file would be thrown
  away then.
- **A calendar grid of the month.** It shows which days have entries but
  not what they say, and takes the same room.

## Consequences

- A day older than the window is still reached by the date picker.
- Do not add the check-in's numbers to this list: the Journal reads what was
  written, Review reads the figures.
