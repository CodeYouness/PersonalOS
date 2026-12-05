# 0087. Search finds words by their start, newest first

- **Status** accepted
- **Date** 2026-12-05
- **Implements** [0037](0037-jarvis-the-check-in-is-the-product.md)
  ("full-text search"), stage 5; builds on
  [0086](0086-sqlite-keeps-the-same-document.md)

## Context

The Journal can show a day and the days written lately (ADR 0078); finding
"the evening I wrote about Marta" meant scrolling. Questions (ADR 0028)
answer from the data but cost a model call and answer, they do not list.

## Decision

- **A Search screen**, `/search?q=`, reached from a field in the Journal's
  "Written lately". It lists the journal, memories, captures, tasks,
  reviews, goals, appointments and people whose text holds **every word of
  the query as the start of a word**, capitals and accents aside. Each word
  found is marked; a result opens its record's screen where it has one (a
  memory opens the journal day it was drawn from); captures, appointments
  and people have no screen and do not link.
- **Newest day first**, then by kind and id, at most `limits.searchResults`
  (50). Recency, not a relevance score: the order is the same on both
  storages and is what a person looking for "when did I" expects.
- **One definition, two engines.** `lib/domain/search.js` says what each
  kind of record says, how a query is read and when a text matches. The
  JSON storage scans the document with it; SQLite keeps an FTS5 table
  (`unicode61`, accents removed) filled from the same text, rebuilt for a
  kind whenever one of its rows changes and whole when its version is
  behind. The contract suite checks both give the same results.
- **Movements are not in it**: Money keeps its own search (ADR 0058), which
  reads amounts and merchants.
- No model, no integration, nothing stored but the index (rule 3).

## Consequences

- A word in the middle of another ("etto" in "cornetto") is not found; a
  query is words, not substrings.
- Adding a kind, or changing what one says, bumps `SEARCH_INDEX_VERSION`
  so SQLite rebuilds its index on the next read.
- Questions stay the way to ask *about* the data; search is the way to
  find it again.
