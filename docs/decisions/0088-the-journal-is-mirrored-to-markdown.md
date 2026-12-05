# 0088. The journal is mirrored to Markdown, one file per day

- **Status** accepted
- **Date** 2026-12-05
- **Implements** [0037](0037-jarvis-the-check-in-is-the-product.md)
  ("the journal's truth is in the store, mirrored to Markdown"), stage 5

## Context

The journal is the most personal thing the system holds and the one most
worth keeping past any app. In the store it is a collection inside a JSON
document, or rows in SQLite (ADR 0086): readable, but not by a notes app,
`grep` or a sync folder.

## Decision

- **One Markdown file per day with an entry**, at
  `<DATA_DIR>/journal/YYYY/YYYY-MM-DD.md`: a notice that it is a mirror, a
  heading naming the day, then each entry, oldest first, under the time it
  was said, its text as written, and its tags when it has any.
- **The store stays the truth.** The mirror is rebuilt from it: a file is
  rewritten only when its text changed, and a day with no entry left loses
  its file. Only files named by a day inside a year folder are ever
  removed; anything else in the folder is left alone. Edits made to a file
  are overwritten, and the notice says so.
- **Kept current by `npm run serve`**, by the same test as the scheduler
  (ADR 0062): one pass at start, then one two seconds after the store
  changes, so a burst of writes is one pass. A failed pass is logged and
  never reaches the write that caused it. `npm run journal:mirror` runs a
  pass by hand.
- Memories drawn from an entry are not in its file: they live in the store,
  with their origin (rule 7).

## Consequences

- The journal can be read, searched and backed up with any tool, and
  survives the app. Deleting the folder loses nothing: the next pass
  rebuilds it.
- `npm run data:move` (ADR 0085) carries the folder with the rest; the
  nightly backup does not copy it, since the store it is made from is
  copied.
- Dev and the sandbox do not write a mirror; run the command if you want
  one there.
