# Architecture

## The shape of the thing

PersonalOS is not a dashboard with sections. It is one repeated gesture — you
say something — plus a graph of what that produced, and everything else is
consequence.

```
   text (capture bar, voice, later Telegram)
        |
        v
   lib/store.js writes the raw capture, `unclassified` -- before any tier runs
        |
        v
   classify()  ->  { destination, title, person, urgency }
        |          model first, keyword rules underneath, never fails
        v
   normalise -> link -> lib/store.js writes:
        |          the capture's destination and route, a memory entry, the
        |          destination record, the links between them, and an event
        v
   cards read the last saved value -- never the model, never an integration
```

## Layers

| Layer | Where | May depend on |
| --- | --- | --- |
| Screens and routes | `app/` | `lib/store.js`, `lib/actions/`, `lib/domain/`, `lib/domain/derive/`, config |
| Actions | `lib/actions/` | `lib/store.js`, `lib/domain/`, config -- never imported by the store |
| Data access | `lib/store.js` | the active adapter; `lib/domain/` and `personalos.config.js` for the operations that span entities (filing a capture, correcting one) |
| Storage adapters | `lib/adapters/` | `lib/domain/`, `lib/config/` |
| Derivations | `lib/domain/derive/` | `lib/domain/` only — pure functions |
| Pure domain | `lib/domain/` | nothing |
| Integrations | `lib/integrations/` | `lib/store.js`, `lib/domain/` |
| Configuration | `lib/config/`, `personalos.config.js` | `lib/domain/` (dates, to inject the timezone) |

Five rules hold this together, and each is enforceable rather than
aspirational.

**Nothing reaches storage except through `lib/store.js`.** Not a component,
not a route handler, not a script. When that holds, moving from a JSON file to
Postgres is a rewrite of one adapter.

**`lib/` runs under plain Node.** Relative imports only, no `@/` alias, no
bundler assumptions. The alias belongs to `app/` and `components/`. This is
what lets a one-off migration or an import script reuse the real data layer
instead of reimplementing it.

**Derivations live in `lib/domain/derive/`.** One implementation per question.
A card never computes "is this overdue" itself.

**Integrations write; they are never called during a render** (ADR 0010).

**`lib/domain/` never imports configuration** (ADR 0012). It must stay safe
to import from a client component, and `lib/config/env.js` also carries
secrets that must never reach a browser bundle. So the dependency runs the
other way: `env.js` hands `lib/domain/dates.js` the configured timezone
through a function call at import time, rather than `dates.js` importing
`env.js` to read it.

## The graph

Relations are their own collection (ADR 0006). Every id carries its entity
type as a prefix, so a reference is a self-describing string, and
`lib/domain/refs.js` validates one at the boundary.

Reading a relation is a join, so the store exposes named domain operations —
`getTasksForPerson`, `getTasksForGoal`, `getMemoryOrigin`, plus the generic
`getRelated` / `getReferrers`. A component asks for the tasks of a person; it
never asks for links with rel `involves`.

## The adapter contract

`lib/adapters/contract.js` lists the operations an adapter must provide, in
the language of the domain. `tests/store/adapter-contract.js` is a suite
parameterised by adapter: it runs on the adapter with its document in the
JSON file and in SQLite (`PERSONALOS_STORAGE`, ADR 0086), and a database
adapter written query by query would run the same file. That is why the
contract is a file and not a comment.

The adapter in `lib/adapters/json/index.js` holds every domain rule once and
reaches its document through `lib/adapters/json/backend.js`: the JSON file
(`file.js`) or SQLite (`lib/adapters/sqlite/database.js`), one row per
record, every mutation one transaction.

## Schema versions

The document carries `schemaVersion`. `lib/adapters/json/migrations.js` is a
pure function from an old shape to the current one — pure so it can be tested
without a disk, idempotent because every read of an old file calls it. The
caller copies the file aside before rewriting it. The one input beyond the
document is the configured timezone: v8 resolves `horizonSetOn` to the
user's day (ADR 0021), so a test sets it with `setDefaultTimezone`.

The seed is versioned with the code and must never be behind it; `readSeed`
throws if it is.

## Data flow, concretely

- A **read** in a screen: server component or route handler calls
  `lib/store.js`, then a function from `derive/` if a number is involved.
- A **write** from the UI: the screen posts to its route and the route calls
  the store. A write that changes one value may update optimistically and
  roll that value back on failure (`HabitsList`); a write that changes the
  shape of a list -- its order, its membership -- posts first and re-renders
  from what the server actually holds (`HabitsManager`), because there is no
  single value to roll back. Either way a failure re-reads real state rather
  than leaving the screen telling a story that was never saved.
- A **capture**: the request writes the capture first, `unclassified`, so
  the sentence is saved before any model or rule runs (ADR 0037); classify
  then decides a destination, the capture is marked with it in a second
  write, and the request files a memory entry, the destination record, the
  links, and an event. Between the two writes a reader sees an
  `unclassified` capture, which the capture log renders; if the request
  dies there, that is what stays.
- A **sync**: runs outside the request cycle, writes observations or
  transactions through the store, updates its `SyncState`.

## The scheduler

`lib/scheduler/` (ADRs 0062, 0063, 0066) runs what the system does on its own
clock. It lives in the `serve` process, so its writes share the write queue
of every route (ADR 0011).

- `instrumentation.js` (Next's `register()`, Node runtime) calls
  `startScheduler()` in `lib/scheduler/start.js` without awaiting it. It
  starts only when `env.schedulerEnabled`, which `scripts/serve.js` sets for
  the `next start` it spawns: never under `dev`, `dev:sandbox`, a script or
  Vitest.
- `createScheduler` (`scheduler.js`) takes its clock, schedules, jobs and
  store as arguments. Each tick asks, per schedule, `dueSlot` from
  `lib/domain/derive/schedule.js` -- the schedule's rule, the last run in the
  run log and now through `lib/domain/dates.js` -- and runs what is due, one
  run per schedule at a time. The job contract is documented at the top of
  `scheduler.js`; the jobs are registered in `jobs.js`.
- A due schedule that declares `needs` is asked for first, through the
  `ready` argument -- `isMachineReady` in `machine.js`, which reads the Mac's
  lock from `ioreg`. Not ready is no run and no record: the slot stays owed
  and the next tick asks again (ADR 0066).
- Every run is written to the run log through `store.recordRun`; a job that
  throws is recorded `failed` and the loop goes on.
- Schedules are declared in `personalos.config.js`; a test fails when a
  declared schedule has no job.
- The sync jobs (`sync-jobs.js`) are thin: they call the same
  `runCalendarSync` and `runScalableSync` the scripts call, and map the
  outcome to a run (a source with nothing configured is `skipped`, an expired
  broker login is `failed` with `needs-login`). A failed sync leaves the last
  good data and its date; the run counts what it wrote by kind.
- The backup job (`backup.js`) copies the data file and the finance folder to
  a dated folder in `PERSONALOS_BACKUP_DIR` through `store.backupTo`, then
  prunes old copies by `lib/domain/derive/backup-retention.js`. The
  destination must be an absolute path. With `PERSONALOS_BACKUP_KEY` the
  copy is sealed (`lib/seal.js`, ADR 0109), for a destination that
  is a synced cloud folder.
- Live updates (ADR 0065): a successful write calls `announceChange()` in
  `lib/changes.js`; `GET /api/changes` streams that data-less signal and an
  open page re-reads its saved values. Nothing is pushed and no model or
  integration is called (rule 3).

## The Telegram channel

`lib/telegram/` (ADR 0064) is the only code that talks to Telegram, both
ways. It is a channel, not an integration: ADR 0010's "the app never calls
out" does not cover it, and ADR 0064 bounds what it may send.

- `startTelegramChannel()` (`start.js`) is called from `instrumentation.js`
  beside the scheduler and not awaited. It starts only when
  `env.schedulerEnabled` and both `env.telegramBotToken` and
  `env.telegramChatId` are set; otherwise no transport is made, and being off
  is recorded once as a skipped run.
- `createTelegramChannel` (`channel.js`) is the long-poll loop. It takes its
  transport, its handler and its sleep as arguments. It reads an update as
  far as its chat id, drops anything not from the one chat, hands a text to
  the handler and sends back the line the handler returns. An update is
  acknowledged only by the next request, after it was handled; a failure
  backs off and retries, and never leaves the loop.
- `makeTelegramTransport` (`transport.js`) is the one place a request is
  made. Its errors never carry the address, which holds the token.
- `handleTelegramText` (`handle.js`) is the loop's handler: a reply to an
  evening reminder is filed with `answerCheckin` on the reminder's day; a
  text that ends with a question mark is answered with `ask(question, {
  brief: true })` (ADR 0071);
  any other text is filed with `fileCapture` (`lib/capture.js`), the entry
  point `POST /api/capture` files through too (ADR 0069).
- `handleCheckinTap` (`checkin.js`) is the handler of a tap on the check-in's
  buttons (ADR 0103): it files through `answerCheckin` and returns the
  message as it now reads, which the loop edits in place. A tap on a message
  no run knows records it as today's reminder (`reminder-runs.js`, ADR 0105).
- `handleCheckinForm` (`form.js`) is the handler of what the check-in form
  sent back (ADR 0111). Its page is `telegram-form/`, static, hosted outside
  the app and knowing nothing of the data: `form-link.js` writes what it asks
  into the button's address, after the `#`. The two share the short keys and
  the letters of the message, and `tests/telegram/form.test.js` holds them
  together.
- `telegramSender` (`send.js`) is what a schedule sends with; the
  reminder's job is `lib/scheduler/reminder.js` (ADR 0068).
- Failure alerts (ADR 0069): the scheduler tells `afterRun` of every run it
  recorded; the real one is `makeFailureAlerter` (`lib/scheduler/alerts.js`),
  which asks `failureAlert` (`lib/domain/derive/run-alerts.js`) and sends
  the schedule's fixed sentence. It cannot fail a run.
- No route, page or component imports `lib/telegram/`. Nothing is exposed to
  the internet: the server asks, Telegram answers.

## The action registry

`lib/actions/registry.js` (ADR 0037) names every write a channel can make on
your behalf -- a capture, an answer in the check-in, later Telegram and the
skills. Each action is a definition in `lib/actions/definitions/`: a JSON
Schema for its params (a model's tool input schema too), a risk class, a
`parse` that reuses the domain's checks, a `run` that calls a write the store
already has, an `undo`, and the receipt line. The store holds the rules; an
action adds none, so a write made through an action and the same write made
from a screen land the same.

`runActions` runs a list in order and returns a receipt, one line per
request. A request with an unknown name or bad params writes nothing; one
the store refuses is filed as failed; one failure never stops the rest, since
each is its own queued write (ADR 0011). Every action that ran is kept as a
record in the store's `actions`, with what undo restores, so `receiptFor`
rebuilds the receipt after a refresh and `undoAction` -- behind
`POST /api/actions/[id]/undo` -- undoes one line, refused once what it wrote
was touched since (ADR 0013's rule). Accepting, discarding and undoing one
action take turns (ADR 0108), so a double tap makes or undoes it once. An action whose origin is the record
another action wrote -- a habit ticked from the journal entry a check-in
answer wrote -- stands on that record: undoing the record's line undoes it
too, and is refused while one of them cannot be. Reading a receipt reads the
store and nothing else (rule 3).

The registry sits above the store and depends on it; the store never imports
the registry, so `lib/store.js` stays the one way to the data and an action is
just another caller.

## The check-in

The check-in (ADR 0037) is the registry's first caller. Its questions are
**derived**, never stored: `checkinQuestions` in
`lib/domain/derive/checkin.js` reads the day's log and the habits -- a habit
scheduled that day, mood, energy, time, and the open question -- and says
which the day already answers. A habit counted from a time area (ADR 0039)
is not a question: `countedHabits` lists it beside them, and its day is
derived from the time by `habitValueOn` in `lib/domain/derive/habits.js`, the
one reading of a habit's day that every habit number goes through. Its
answers **go through the registry**:
`lib/checkin/closed.js` turns a closed answer into action requests by rules,
and `lib/checkin/day.js` recomputes the questions from the store (never
trusting a client's list), runs the requests under the origin `checkin` and
returns the lines. `GET /api/checkin` asks a day; `POST /api/checkin` files a
list of answers and answers with the questions recomputed, that request's
lines and the day's whole receipt. Both are behind the phone gate. Computing
the questions and filing a closed answer call no model -- held by
`tests/lint/checkin-no-model.test.js`, which walks every import the panel
and `lib/checkin/day.js` reach.

The open answer is the second tier. It is filed as a journal entry first;
then, on that POST only, `lib/checkin/interpret.js` asks the small model
(`defaultModels.checkin`, through `lib/ai/provider.js`) for a list of
actions -- one forced tool, `file_actions`, offering every model-callable
action but `journal.add`, each with its schema from the registry, and told
the day, the habits it still leaves open, your categories and account names. The
list is shape-checked there and filed through `runActions` like any other,
so every value is checked by the action's own `parse`; each action is made
under the origin `checkin` with the entry as its id, and each record it
writes gets a `derived_from` link to the entry. `lib/checkin/day.js` takes
the reader as an argument and never imports it, so the route is the one
place the check-in reaches a model, and only through that module -- the lint
test holds this too. No key, an error, a timeout (`limits.checkinTimeoutMs`),
a reply cut off at `limits.checkinMaxTokens` or junk: the entry is all that
is filed, and the answer still succeeds (rule 2).

The open answer's reader is told only what the day still leaves open --
the habits with no value and no skip reason, whether the time is declared --
and the habits counted from a time area, as time and never as habits to
tick; read again after the entry is kept, and a request for something the
day already says, or for a habit counted from time, is dropped before
`runActions`, so a closed answer is never filed twice from the note and a
habit the time answers is never ticked. The store refuses that tick anyway
(`logHabitValue`), so no caller can go round the rule.

The check-in's screen is the panel at the top of Home: a server component
(`components/CheckinPanel.js`) reads the day the address names
(`?checkin=`, one of the last seven, else today) through
`lib/checkin/day.js`'s `checkinDay` -- the questions, the day's answers, its
notes with what was filed from each, and the week strip, derived by
`checkinWeek` on every read -- and hands it to a client panel whose state
transitions live in a pure reducer (`components/checkinReducer.js`). The
panel shows the server's state -- what the page was rendered with, or what
the route answered -- and keeps only what has not been sent yet and where
you are: the question shown, those set aside, whether the sheet of every
answer is open. Picking a day changes the address, so the server reads it;
the panel fetches nothing on load.

The rest of Home (ADR 0040) is the page itself, `app/page.js`: it reads the
store once, derives with `lib/domain/derive/home.js` -- `needsYou`,
`worthNoting`, `homeTiles`, which compose the task, habit, review, week and
finance derivations rather than repeat them -- and hands the results to
presentational sections (`components/HomeSections.js`). Nothing is kept in
the browser, so the check-in's `router.refresh()` redraws them from what it
filed. The one client island is the row that opens the capture log, which
asks the shell for it with a window event (`components/captureLog.js`)
instead of owning the drawer's state. `tests/app/home-page-imports.test.js`
holds rule 3: nothing Home imports reaches a model or an integration.

## Extension points

- **Storage.** Add `lib/adapters/<name>/`, implement the contract, run the
  suite, switch the adapter in `lib/store.js`.
- **Relations.** Add a `rel` to `LINK_RELS` and document it in `domain.md`.
- **Destinations.** `DESTINATIONS` in `personalos.config.js`.
- **Actions.** A definition in `lib/actions/definitions/`, listed in
  `lib/actions/registry.js`, documented in `domain.md`'s table.
- **Integrations.** Implement the contract, register it, flag it in config.
- **Model provider.** Classify, extract and answer each make one call that
  must answer with one tool, through `callTool` in `lib/ai/provider.js` (ADR
  0037); only `lib/ai/providers/anthropic.js` imports the SDK, which ESLint
  enforces. It forces the tool where the model accepts that, and offers it
  where the model does not (Sonnet 5.5, ADR 0030).
- **Cards.** Each owns a screen section and its own API route, and never
  reaches into another card's data. A card that only displays lives on its
  screen, not on Home (ADR 0040); Home gains a row or a note, not a card. How it looks follows
  `docs/design/ui-rules.md` (ADR 0038), styled in `app/globals.css` with its
  tokens.

## The AI context layer

`lib/ai/context/` (#172, ADR 0028) is what the model is allowed to know when
it answers. It is built for questions first; the classifier and extraction
keep their own prompts until they move. One entry point:

```
buildContext('question') -> { today, week: { from, to }, timezone, trackedSince, items, summarised, read, tooLarge }
item = { id, type, label, content, labels, opens }
```

An item is one thing a screen shows, written as plain text and cited by `id`:
the record's own reference, or `profile`. `read.js` reads every collection
whole through `lib/store.js` -- no default page, no window -- because "not in
your data" is a claim about the whole archive; `getLoggedDays` exists so the
day-keyed daily logs can be read that way. `build.js` is pure: links become
words on the records they join, a capture that filed a record rides on it, a
memory that only repeats its capture is left out, and `labels` say how a
record stands (`done`, `overdue`, `archived`, `expired`, `unconfirmed`;
`overdue` is `isOverdue` from `lib/domain/derive/tasks.js`, so a done task is
never overdue). A computed number is never written a second time: an account's
value comes from `accountValueOn` (rule 6). Event payloads are not sent beyond a short list of
vocabulary keys, since one of them holds the sentence of a deleted capture.

**Computed figures** (#174) are appended after the records: `figures-finance.js`
and `figures-life.js` call the derivations the screens call (`financeOverview`,
`flowMonths`, `monthFlows`, `savingsReading`, `yearFlows`, `streak`,
`windowSummary`, `historyRows`, `healthAverages`, `weightTrend`, `dayTotals`,
`goalBoard`) with the screens' arguments, so the number in an answer is the
number on the screen, and add no arithmetic of their own. A figure is an
ordinary item of type `figure` with the id `figure:<what>:<period>[:<detail>]`
(docs/domain.md, Computed figure, has the list); an unknown is omitted, never
zero. `lib/answer.js` checks a citation's id by shape first (`isCitationId`: a
record reference, `profile` or a figure id) and then by membership in what was
sent, which stays the real check; the prompt lets a total, difference,
average, rate or comparison be stated only by citing a figure.

**The size budget** (#175, ADR 0028). The context is measured on what is sent:
`serializeContext(context)` (`serialize.js`) returns the exact JSON placed in
the `<context>` block -- items reduced to `{ id, type, label, content,
labels }`, `<` escaped, plus today, the week, the timezone, `trackedSince` and
`summarised` -- and `lib/answer.js` builds its block from the same call, so
the measure cannot drift from what the model reads. `buildContext` hands the
whole context to `fitToBudget` (`budget.js`, pure). Within
`limits.contextMaxChars`, nothing changes. Over it, the transaction items of
a month are replaced by that month's figures (which are already items),
oldest month first, re-measuring after each, stopping as soon as it fits;
the newest `limits.contextRecentMonths` months holding transactions up to today, and any
month with no monthly figure (`flowMonths`: before "tracked since"), are never
summarised. `summarised` says `{ before }`, the first month listed in
full after the summarised ones -- plus `since` when older months (before
"tracked since") stay whole, so it never claims more than was summarised. Still over: `tooLarge`, nothing else is cut, and `answerQuestion`
returns `too-large` without calling the model (after `no-model`, which comes
first). The route passes `summarised` on an answer and a not-in-data, and
answers `too-large` with a 200; nothing is written.

A question is asked through `ask(question)` (`lib/answer.js`, ADR 0070), by
the route and by the Telegram channel. It builds the whole context; when
that is `tooLarge` it asks the classify model which parts and months the
question needs (`chooseParts`: the question alone, no data), builds the
context again with `buildContext('question', { read })` and asks over that.
`lib/ai/context/parts.js` says which part an item is in (`partOf`), which
month it belongs to, and what a choice leaves; it is pure, and the context
layer still never calls a model. The context then carries `read`, which is
serialised only when set, and the answer carries it to the panel.

`opens` (#173) is where a citation of the item goes: a site-relative address,
or `null` when the record has no screen of its own and the panel expands its
`content` in place. It is decided here, from the record, and **never reaches
the model**: `serializeContext` strips it from the JSON the model sees, so the
model cannot invent or alter an address, and `lib/answer.js` copies it onto a
citation from the context, not from the reply. Each address is spelled once in
`lib/domain/addresses.js` (pure; the screens' own link builders delegate to
it), so a citation can only open what its screen would open. The client still
follows only a plain site-relative address (`components/answerCitations.js`).

The route is `POST /api/questions`: it validates the question
(`limits.questionMaxChars`), builds the context, and hands both to
`lib/answer.js`, which asks the model through one forced tool and checks what
comes back. It writes nothing. Loading a page never reaches it (rule 3).

The rule the layer exists to establish: **no feature builds its own prompt.**
A feature asks for context and passes it to a prompt module. Without that,
every new card invents its own retrieval and its own token budget, and
changing what the AI knows means editing fifteen files.

## Planned, not built

**Demo mode.** `PERSONALOS_MODE=demo` pointing `DATA_DIR` at a read-only demo
dataset with integrations disabled, so the difference between a demo and a
personal install is an environment variable, never a code change.

## What is intentionally simple

- **One JSON document, rewritten whole on every change.** A single person
  generates a few thousand rows a year. A file you can open and read with your
  own eyes is worth more than query power you will not use.
- **A write queue rather than optimistic locking.** Two requests in one
  Next.js process overlap easily — the capture bar saving while a card
  refreshes — so the JSON adapter serialises every read-modify-write on one
  promise chain and gives each temporary file a unique name. Within a process
  that is enough. Across two processes it is not, and neither would a lock
  file be worth its failure modes: the day you write from a phone and a laptop
  at once is the day to move to a database -- and SQLite storage
  (`PERSONALOS_STORAGE=sqlite`, ADR 0086) makes each write one transaction
  that another process waits for. See
  [0011](decisions/0011-writes-are-serialised-in-process.md).
- **An in-memory link scan rather than an index.** At this volume a filter
  over an array is instant. When it stops being instant, the adapter builds a
  map on read; nothing above it changes.
- **Positions rewritten per band on reorder.** Smarter schemes exist for not
  rewriting thousands of rows. You have a few dozen.

## What must stay replaceable

The storage adapter, the model provider, the capture surface, and every
integration. Each has an ADR explaining what moving it costs.
