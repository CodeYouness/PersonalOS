# 0085. Personal data lives outside the repository

- **Status** accepted
- **Date** 2026-12-05
- **Implements** [0037](0037-jarvis-the-check-in-is-the-product.md)
  ("personal data, documents and personal skills live outside this public
  repository"), stage 5

## Context

The repository is public. Personal data sat in its `data/` folder, kept out
of git only by `.gitignore`: `personalos.json`, its backups and the
statements under `data/finance/`. `DATA_DIR` could already point elsewhere,
but two things made that unsafe:

- **The seed had to be copied there.** `seed.json` was read from the data
  directory, so a directory of its own needed a copy of a versioned file
  that then fell behind the code.
- **Only the server read `.env.local`.** `next` loads it; the scripts --
  the writer lock in `serve` and `dev`, the importers, `data:reset` -- read
  only the shell. `DATA_DIR` set in `.env.local` would have the server on
  one directory and `data:import-statement` writing into the repository's.

## Decision

- **The seed comes from the data directory when it has one, else from the
  repository.** The sandbox and the tests keep their own seed beside their
  data; a real data directory holds no code.
- **`lib/config/env.js` loads the `.env` files itself**, through
  `@next/env`, before it reads anything -- the way `next dev` does, a
  variable exported in the shell winning. Every script now sees what the
  server sees. Under vitest `.env.local` is not read.
- **`npm run data:move -- <directory> [--write]`** moves the data: a dry run
  by default; with `--write` it takes the writer lock, copies every entry
  but the seed and the lock, compares each copy byte for byte, and only then
  removes the originals. It refuses a destination inside the repository,
  the data directory itself or one that holds anything. It does not edit
  `.env.local`: it prints the `DATA_DIR=` line to add.
- **The old directory keeps a `moved.json` marker.** A command that has not
  been given the new `DATA_DIR` stops, naming the new directory, instead of
  starting a fresh document from the seed as if the data were gone.

`DATA_DIR` still defaults to `data`: moving is the owner's step, once, on
the Mac, and nothing changes until it is run.

## Consequences

- After the move, the repository folder holds only code. A clone, a
  worktree or an agent's sandbox never contains personal data, and
  deleting the checkout deletes nothing of yours.
- Statements fetched by the skills go to `<DATA_DIR>/finance/`.
- The backup (ADR 0066) and the restore steps are unchanged, with
  `DATA_DIR` in place of `data/`.
- Documents and personal skills are not moved by this: generated documents
  are files the features that make them will write under `DATA_DIR`.
