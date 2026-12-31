@AGENTS.md

# PersonalOS

A single-user personal dashboard. You say a thing once -- typed or spoken --
and the system decides where it belongs, files it, and the cards read it back.
Everything else is display.

Built from a written spec (`docs/spec.md`). **This repository, not the spec, is
the operational source of truth.** When a decision changes, change the docs and
record why in an ADR. Never leave the spec saying A, the docs saying B and the
code doing C.

## Stack

Next.js 16 (App Router) · JavaScript with JSDoc types (`checkJs`) · JSON file or SQLite
storage on the local path · ESLint + Vitest. Node 22.

## The rules that are not up for negotiation

1. **All reads and writes go through `lib/store.js`.** No component and no
   route handler touches storage. This is what keeps swapping JSON for
   Postgres a one-adapter job.
2. **Capture never fails. At worst it files badly.** Below every model call
   sits a rule-based classifier. If a sentence can be lost, the system has
   broken the only promise that matters.
3. **Loading a page never calls the model, and never calls an integration.**
   Cards read the last saved value. The model runs on a capture, a question, a
   button you pressed, or a scheduled job. Nothing else.
4. **"What day is it" has one answer**, `lib/domain/dates.js`, in
   `USER_TIMEZONE`. Never `new Date().toISOString().slice(0, 10)`.
5. **Relations live in `links`, never as a field on an entity.** A task has no
   `personId`. Ask the store: `getTasksForPerson()`.
6. **Do not store what can be derived.** `overdue`, streaks, totals, net
   worth and its history are computed in `lib/domain/derive/`. The one
   exception is the net worth snapshot, and it is not written until exchange
   rates exist (ADR 0022).
7. **The original is never lost.** A capture keeps its sentence; a journal
   entry keeps its text after a memory is extracted from it. A memory that was
   extracted must be able to say what from.

## Layout

```
app/               routes and screens; may use @/
components/        UI components shared across screens; may use @/
lib/store.js       the data layer facade -- the only import for data
lib/adapters/      contract, the adapter (its document in JSON or SQLite), schema migrations
lib/domain/        pure domain: dates, ids, refs, types
lib/domain/derive/ every computed number, one implementation each
lib/integrations/  contract + registry; no concrete integration yet
lib/config/        the only module that reads process.env
telegram-form/     the check-in form's static page, hosted outside the app (ADR 0111)
personalos.config.js  closed vocabularies and product configuration
data/seed.json     demo starting state, versioned, never written to
design/mockup.html the original mockup: layout history, not the look
docs/design/ui-rules.md  how every screen looks (ADR 0038)
docs/              architecture, domain, development, roadmap, decisions
```

## Rules for changing things

- `lib/` must run under plain Node: **relative imports only, no `@/` alias.**
  Scripts and one-off migrations depend on that.
- The closed vocabularies -- destinations, link relations, event types,
  memory types, bands -- all live in `personalos.config.js` and are validated
  at the store boundary. Add one there and document it in `docs/domain.md`;
  never accept a free-form string in their place.
- Money is an integer in minor units. Never a float.
- An importer writes only the fields its source owns. `categoryId`, `note` and
  links belong to the user and survive a re-import.
- Validate at the boundary. Model output, request bodies and env values are
  untrusted until checked.
- Do not edit the data file -- `<DATA_DIR>/personalos.json`, or `<DATA_DIR>/personalos.sqlite` under `PERSONALOS_STORAGE=sqlite` (ADR 0086); `data/` until it is moved, ADR 0085 -- or `.env.local`: they are the user's.

The judgement calls a review checks -- where a refusal lives, selection by
id, re-reading after a failed write, how numbers look -- are in
`CODING_STANDARDS.md`. The mechanical rules fail `npm run verify`.

## Before you say it is done

```
npm run verify     # lint + typecheck + test + build
```

Then check the behaviour in the browser on `npm run dev:sandbox` -- never
plain `dev`, which migrates and writes the user's data -- and read
`git diff`. For a bug, write
the failing test first, watch it fail, then fix it -- otherwise "it works" is
an opinion.

## Before a substantial change

Read the architecture, find the modules involved, check `docs/decisions/` for a
decision that already covers it, propose a plan, implement, test, update the
docs if a behaviour changed, add an ADR if a new decision was made, read the
diff, commit. `docs/workflow.md` has the long form.

## Git

Conventional Commits with a scope (`feat(store):`). One branch per ticket,
squash on merge, so a feature is one revertible commit. Never run a destructive
git command without saying first what will be lost.

## Personal data and secrets

**The GitHub repository is public.** Secrets live only in `.env.local`; no key
ever gets a `NEXT_PUBLIC_` prefix, which ships it to the browser. Personal data
lives only in the data directory -- `DATA_DIR` in `.env.local`, outside the repository once `npm run data:move` has run (ADR 0085), `data/` (ignored) until then. `npm run check:secrets`
before pushing. Git history does not forget.

## Traps already paid for

- The timezone one (rule 4). It sleeps on a laptop and wakes up on a server.
- Goals never auto-reset. A habit belongs to a day, a promise does not.
- `overdue` is derived from `band` + `bandSetOn`, never stored.
- A transfer between your own accounts is not spending. Aggregations exclude
  it, or your month doubles.
- An account with no observation is unknown, not zero.
- Next 16 changed APIs since most training data. If code that "should work"
  will not compile, read `node_modules/next/dist/docs/` before retrying.

## Picking this up cold

`docs/roadmap.md` says what exists and what comes next. `docs/decisions/` says
why; a new ADR takes the number after the last file in `docs/decisions/`.

Open work is GitHub issues on `CodeYouness/PersonalOS`. Read the open pull
requests before you start: a feature ships as a stack of one-ticket branches,
each based on the one before it, so the branch you need may already exist and
the base you want may not be `main`. A review fix for a lower ticket goes on
that ticket's branch: `.claude/skills/land-stack/SKILL.md` § Before landing.

`docs/handoff/2026-09-03-foundation-v2.md` is history, not a to-do list. Every
ticket it points at is resolved, including the data-loss bug it calls "the bug
that matters" -- writes are serialised in process now (ADR-0011). Read it for
one thing: the findings from an old external review that were already fixed
and must not be re-fixed.

## Deeper

`docs/architecture.md` (layers and boundaries) · `docs/domain.md` (what the
words mean) · `docs/development.md` (how to work here) ·
`docs/roadmap.md` (what is built and what is next) · `docs/decisions/` (why).

## Agent skills

### Issue tracker

Issues live as GitHub issues on `CodeYouness/PersonalOS`, via the `gh` CLI. The
nine foundation-v2 tickets are the exception: they stay on disk, and they are
all closed. Read a spec and each of its tickets in a call of its own: all of
them together run to ~46 KB, more than a tool result holds. See
`docs/agents/issue-tracker.md`.

### Parallel agents

Several agents in one tree -- ownership, which commands only the orchestrator
runs, test data. See `docs/agents/parallel-agents.md`.

### Triage labels

The five canonical roles, each label string equal to its name.
See `docs/agents/triage-labels.md`.

### Ideas inbox

Raw ideas before they've been grilled -- `.scratch/ideas.md`, git-ignored
because this repository is public and an ungrilled idea is personal. Once an
idea is grilled and scoped it becomes a GitHub issue and gets deleted from the
inbox. Not a backlog: an idea left there past its grilling round gets grilled
or thrown away.

### Domain docs

Single-context. The glossary is `docs/domain.md` and the ADRs are in
`docs/decisions/` -- not the `CONTEXT.md` / `docs/adr/` the skills assume.
See `docs/agents/domain.md`.
