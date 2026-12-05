# 0086. SQLite keeps the same document, one row per record

- **Status** accepted
- **Date** 2026-12-05
- **Implements** [0037](0037-jarvis-the-check-in-is-the-product.md)
  ("SQLite with full-text search behind the same adapter contract"), stage 5
- **Amends** [0011](0011-writes-are-serialised-in-process.md) for the
  SQLite storage: a write is one transaction, across processes too

## Context

Stage 5 asks for a second storage behind the contract, to carry full-text
search. The JSON adapter is some 3,700 lines, almost all of them domain
rules -- validation, links, refusals, events -- written against the whole
document. A database adapter written query by query would repeat every rule
and drift from the first one; the contract suite would catch some of the
drift, never all of it.

## Decision

- **One adapter, two places for its document.** `lib/adapters/json/index.js`
  keeps every rule and reaches its document through
  `lib/adapters/json/backend.js`, which is either the JSON file
  (`file.js`) or SQLite (`lib/adapters/sqlite/database.js`), chosen by
  `PERSONALOS_STORAGE` (`json`, the default, or `sqlite`; anything else is
  refused). The adapter's `name` says which. The contract suite runs on both.
- **SQLite holds the document one row per record**:
  `records(collection, position, id, body)` and `meta(key, value)` with the
  schema version and the document's sections in order. A write compares the
  new document with the stored rows and changes only those that differ.
- **Every mutation is one `BEGIN IMMEDIATE` transaction**: read, change,
  write. A refused change rolls back; a second process waits for the lock
  (5 s busy timeout) instead of losing a write. The in-process queue of
  ADR 0011 stays, for the JSON file and for the order of a process's writes.
- **`node:sqlite`, built into Node 22.** No dependency; its experimental
  warning is silenced on load. The file is `<DATA_DIR>/personalos.sqlite`.
- **The same migrations, backups and reset**: an older document is copied
  aside (`VACUUM INTO`) and migrated; the nightly backup copies the database
  the same way; reset backs up and starts again from the seed.
- **`npm run data:convert-storage -- --to sqlite|json [--write]`** moves the
  data between the two: a dry run by default; with `--write`, under the
  writer lock, the target is written whole, read back and compared, the
  source renamed to `<file>.converted-<id>.backup`, and `converted.json`
  left behind, so a command still on the old storage stops and names the
  variable to set instead of starting from the seed.

## Consequences

- Search (the next step of stage 5) is a SQLite index over these rows; the
  JSON storage answers the same question by scanning, so the contract does
  not depend on which one is active.
- A database adapter that speaks SQL for each operation is still possible
  and would run the same suite; it is not needed at one person's volume.
- The data is no longer readable with a text editor once converted; the
  conversion back to JSON is one command.
