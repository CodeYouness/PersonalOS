# Domain

The vocabulary of PersonalOS. Terms mean what this file says they mean, in the
code and in conversation. `lib/domain/types.js` is the machine-readable twin;
when a concept changes, both change in the same commit.

Identifiers and user-facing strings are in English (ADR 0004).

## The three rules that explain everything else

**1 · Relations live in links.** No entity holds a foreign key to another. A
task does not carry a `personId`; there is a Link saying
`task --involves--> person`. One place to look, one place to query, and
relating two things never means writing to either of them. ADR 0006.

**2 · Canonical or derived, never both.** A field is canonical when you decided
it or a source observed it. Anything computable from canonical data is
computed, in `lib/domain/derive/`, and never stored. There is exactly one
documented exception and it is the net worth snapshot. ADR 0008.

**3 · The original is never lost.** A capture keeps its sentence after being
filed. A journal entry keeps its text after a memory is extracted from it.
Everything downstream is a reading, and a reading never replaces what was read.

## Identity

Every entity's id carries its type as a prefix: `task_9f2c`, `person_seed_1`.
That is what lets a reference be a plain string everywhere — in a link, in an
event subject, in a memory's provenance — instead of a `{type, id}` pair every
caller has to assemble. `lib/domain/refs.js` parses and validates them; a
prefix outside `ENTITY_TYPES` is rejected at the boundary.

Every canonical entity also carries `createdAt`, `updatedAt` and `source`.
`source` answers "who created this" — `user`, `capture`, `journal`,
`checkin` (an answer given in the check-in, ADR 0037), `integration`,
`derived`, `seed` — which is the first question worth asking when a record
looks wrong.

---

## Link

**Is** an edge in the life graph: two references and a relation.

**Is not** free-form. `rel` comes from `LINK_RELS` in `personalos.config.js`.
An open vocabulary would be unqueryable within a year, because nobody
remembers whether it was `belongs_to`, `belongsTo` or `parent`.

**Has** `from`, `to`, `rel`, `confidence`, `createdAt`, `source`.

**The vocabulary**

| rel | Reads as | Typical use |
| --- | --- | --- |
| `belongs_to` | child → parent | task → goal · goal → project · habit → goal |
| `involves` | a person takes part | task → person · event → person |
| `about` | loose subject matter | memory → anything · capture → what it produced |
| `derived_from` | provenance | memory → journal · memory → capture · task or transaction → the journal entry a check-in's open answer wrote |
| `funds` | money aimed at something | transaction → goal |
| `refund_of` | a refund → the purchase it gives money back for | transaction (money in) → transaction (money out), checked by the store (Refund, ADR 0055) |
| `protects` | an if-then commitment → the goal it is a plan for | commitment → goal, made with the commitment and only then (Commitment, ADR 0090) |
| `measured_by` | an experiment → a habit it is kept by | experiment → habit, made when the experiment is declared and only then (Experiment, "A challenge", ADR 0098) |

Links are a **set**: the same two things related the same way twice is one
fact. Deleting an entity deletes its links, because an edge pointing at
nothing is worse than no edge.

`confidence` is null when you made the link and a number when a model
proposed it. That is what will let a future review ask "do you want to keep
this connection?" instead of silently asserting it.

---

## Capture

**Is** the raw sentence you said, kept verbatim, plus what the system decided
to do with it.

**Is not** a task. A capture may produce a task, a meal, a transaction, or
nothing but a memory entry.

**Saved before it is classified** (ADR 0037). The capture route writes the
capture -- the sentence, its origin, when it was said -- before the model or
the rules run, `route: unclassified`, in the destination chosen up front or
`memory`. When the classifier answers, the capture is marked with its
destination and route, and only then is its record filed. A model that hangs,
a classifier that throws, a store that refuses the marking, or a process that
dies mid-request leaves the sentence saved and `unclassified`: the response
(when there is one) says `route: unclassified` and the receipt line "Saved …
· not filed yet", it gets its memory entry if the request lives to write
one, and no `capture.filed` event claims it was filed. The
capture log shows it with an `unclassified` badge, counted with the rules'
captures on the topbar, and Refile files it by hand. A refused filing after
the marking stays what it was before: a classified capture with no record.

**Has** `text`, `origin`, `destination`, `route`, `saidAt`, and optionally `clientId`.

`saidAt` is the instant the sentence was said (ADR 0033). `createdAt` is when
the record was written; they differ when a sentence waited on the phone. Every
day a capture decides -- a meal's, a weight's, a transaction's, the `saidOn` the
classifier and the keyword rules read "domani" from -- comes from `saidAt` in
`USER_TIMEZONE`; Refile reads the original capture's. A capture made with no
`saidAt` has `saidAt` equal to `createdAt`. The route accepts any past instant,
treats one up to `limits.saidAtDriftMinutes` ahead as now, and refuses a later
or malformed one with 400. The capture log shows the said time when it differs
from `createdAt` by more than that allowance.

`clientId` is an id a client makes once per sentence (a UUID on the Shortcut), a
non-blank string of at most `limits.clientIdMaxLength` characters. There is one
capture per `(origin, clientId)`: a second create with the same pair writes
nothing and returns the existing capture, and the route answers it with that
capture's response and a 200 (ADR 0033). A capture without one is never
deduplicated. The same `clientId` under another `origin` is another capture.

`origin` is the surface the sentence arrived through, one of `CAPTURE_ORIGINS`:
`bar` (the capture bar, on any device), `shortcut` (the iPhone Shortcut) or
`telegram` (the Telegram channel, ADR 0069; its `clientId` is
`telegram:<update id>`). It names the surface, not the device: a
browser on the phone is still `bar`. Validated in the store; a missing one is
`bar`, an unknown one is refused (the route answers 400). The capture log marks
any origin other than `bar`. `source` is who created
the record. They were one field in v1 and confusing everybody.

`destination` is one of the eight in `DESTINATIONS`: `task`, `people`,
`finance`, `nutrition`, `health`, `goals`, `memory`, `appointment`. Validated
against that list, never trusted from the model.

| destination | What belongs there | What does not |
| --- | --- | --- |
| `task` | something to do | a thing at a set day and time (`appointment`) |
| `people` | something to do that is owed to, or involves, a person the sentence names | a fact about a person (`memory`) |
| `finance` | money that moved: spent, paid, received, refunded | |
| `nutrition` | something eaten or drunk | |
| `health` | your body: your weight on a scale, training done -- kilos lifted are training, not your weight -- sleep, a symptom | |
| `goals` | a promise to yourself: something you mean to achieve | something already done |
| `memory` | something worth knowing and nothing to do: a fact, a preference, a decision -- about you, a person or a place | |
| `appointment` | a thing happening at a stated day and time | a deadline with no time ("by Friday" is a `task`) |

The classifier is told these same meanings, in its own words
(`lib/classify.js`). Nothing keeps the two in step: a row changed here is
changed there by hand.

`route` records **how** the destination was decided, one of `CAPTURE_ROUTES`:
`model`, `rules`, or `unclassified` -- nothing has decided it, because the
classifier has not answered yet or never did. This field exists because a
silent fallback is a lie. Without it, an expired API key looks like a model
that quietly got worse, and you would not find out for days.

The rules are a keyword table in English and Italian (`RULE_PATTERNS` in
`lib/classify.js`): money that moved ("pagato", "speso", an amount in euro),
a meal eaten ("mangiato", "a pranzo ..."), the body ("palestra", "dormito",
"8000 passi", a weight in kg), a goal ("obiettivo"); anything else is a task.
A capture waits for the model `limits.classifyTimeoutMs` per try, then the
rules file it.

**`text` never changes once written, and `route` once decided.** `text` is
the sentence kept verbatim (rule 7). `route` goes from `unclassified` to
`model` or `rules` once, when the classifier answers -- the store refuses any
other change to it -- and is then a historical fact about how the *original*
destination was decided, not the current one. A capture refiled while
`unclassified` stays `unclassified`: no tier decided it, you did.
**`destination` can change** — see "Correcting a capture" below.

**One sentence may name several things** (ADR 0101). The model may read, after
the first, up to `limits.captureMoreMax` others to do or to achieve (`task`,
`people`, `goals`), and each files its own record with its own `about` link.
`destination` is the first one's. Money, a meal, a weight and an appointment
stay one to a sentence, and with no model the whole sentence is one record.

**Journal is deliberately not a destination.** Writing a diary is not a
sentence that got filed somewhere; it is its own act, with its own entity.

### Correcting a capture

Filing can be wrong, and the correction is a first-class action, not a silent
edit:

| Action | Removes | Survives |
| --- | --- | --- |
| **Undo** | every produced record (task/goal/appointment/meal/measurement) and its links | the capture and its memory entry — the fact you said it stays true |
| **Refile** | same as Undo, then files into a new `destination` (a new record if that destination is `task`/`people`/`goals`/`nutrition`, or `health` when the sentence names a weight) | the capture; `destination` is updated, `route` is not |
| **Delete** | everything the capture produced — capture, memory entry, produced record, links | nothing |

A capture that filed several records (ADR 0101) is corrected whole: Undo,
Refile and Delete act on all of them, and one of them touched since locks
Undo and Refile. Refile files the whole sentence as one record.

Undo only applies where there is a produced record to retract — today that
is `task`, `people`, `goals`, `appointment` and `nutrition`, and `health`
when it filed a weight; `finance` and `memory`, and a `health` capture with
no weight, have nothing for Undo to act on beyond Delete. Refile has no such
restriction: it works from any destination, including the three that file as
capture + memory only — there is simply nothing to retract before it creates
the new record. Refiling *into* `appointment` is one of those: the drawer has
no date/time input, so it only updates `destination` — same as refiling into
any of the three, and unlike refiling into `task`/`people`/`goals`/`nutrition`.
Refiling *into* `nutrition` files a meal, estimated when a model is
available and by name only when not. Refiling *into* `health` files a weight
when the sentence names one, and nothing beyond `destination` when it does
not.

Both are refused once the produced record has been touched since creation
(`completedAt` set, or `updatedAt !== createdAt`): the user's own work on that
record outranks a correction made from the capture log. Delete carries no such
guard — it is explicit and always available, which is also why it is the one
action that asks for confirmation first.

Each correction is its own event — `capture.undone`, `capture.refiled`,
`capture.deleted` — so nothing about it is silent. See
[ADR-0013](decisions/0013-a-capture-can-be-corrected-after-filing.md).

### Voice note

A capture said aloud (ADR 0093): the audio, kept under
`<DATA_DIR>/voice/YYYY/YYYY-MM-DD/`, and a `voiceNotes` record of it -- its
file, media type (`VOICE_AUDIO_TYPES`), origin, `clientId`, when it was said,
when it was filed (`filedAt`) and why the last try did not (`failure`).

It is transcribed on the machine by whisper.cpp and its words filed as a
capture, which links to it `derived_from`; the words are that capture's text
and nowhere else. A note not filed -- no model set, a failed or empty
transcription -- stays **waiting**, with its audio, until `npm run voice:file`
files it. A note is never deleted by the system.

---

## Journal Entry

Read on the Journal one day at a time; beside it, **Written lately**
(`journalDays`, ADR 0078) lists the days of the last
`limits.journalRecentDays` with an entry, newest first, each with how many
and the first words of its earliest entry. Derived, never stored.

**Is** what you wrote, in your own words.

**Is not** structured, and not summarised. Several entries may share a day — a
morning thought and an evening one are two things, not a document to be
merged.

**Has** `date` (day key), `text`, `tags`, `saidAt` (instant) and, when it came
from the phone, `clientId`.

`saidAt` is when it was said; the Journal screen shows its time. For an entry
written in the browser it equals `createdAt`. An entry sent with a `saidAt`
(the phone's journal Shortcut) takes its `date` from that instant's day in
`USER_TIMEZONE`, so one dictated at 23:50 and delivered the next morning stays
on the evening it belongs to. If a `date` comes with it, `saidAt` wins and the
`date` is ignored: a sentence is never refused for saying too much. `clientId` makes a resend write nothing and answer
the first entry; see ADR-0033 and `docs/shortcuts.md`.

`date` is the day the entry is about: today or any day before it, never one
after. Writing at 01:00 about the evening before is the normal case, not the
exception.

**Never rewritten by the system.** The AI may propose extracting something
from it; the entry itself stays exactly as you typed it, forever retrievable.

**You may correct it until something is drawn from it.** While a memory
derives from the entry, its text is fixed -- the memory quotes it -- and
correcting it means removing that memory first. **Deleting an entry deletes
the memories drawn from it**: a reading does not outlive what it read.
See
[ADR-0027](decisions/0027-a-memory-is-accepted-from-one-entry-and-goes-with-it.md).

---

## Memory

**Is** something the system claims to know.

**Is not** the journal, and not a copy of it. Memory is *derived*: the journal
entry or the capture stays the primary record.

**Has** `type`, `content`, `confidence`, `tags`, `validFrom`, `validUntil`.

**Types**

| type | Example |
| --- | --- |
| `fact` | "I have a Netflix subscription." |
| `preference` | "I prefer passive investing." |
| `decision` | "I decided not to buy a car this year." |
| `context` | "The Nordis contract is the priority this quarter." |
| `observation` | "Spent more than usual on restaurants for three months." |
| `event` | "Met Marco on 2 September." |

**The rule that keeps memory honest:** an entry whose `source` is not `user`
must carry a `derived_from` link to its origin. The store rejects it
otherwise. There are no orphan memories asserting facts with nothing behind
them, and deleting a memory never touches the writing it came from.

### Extraction

**Extraction** is asking what in one journal entry is worth remembering. You
ask, entry by entry; nothing extracts on its own. The answer is a handful of
**proposals** -- a type, a content, the model's confidence -- and a proposal
is not a memory: it is a reading nobody has confirmed, it is never stored,
and one you leave undecided is gone.

Extraction reads the entry and the memories already drawn from it, and does
not propose those again. It may come back with nothing, and "nothing here
worth remembering" is a real answer, not a failure.

A proposal is a reading of the entry as it stands. Correcting the entry
throws its proposals away: a memory must be able to quote what its entry
says, not what it used to say.

You may reword a proposal or change its type, then accept or discard it.
**Accepting writes the memory**, `source: journal`, derived from that one
entry, with confidence 1: you have vouched for it. A confidence below 1 means
the system holds a claim no one has confirmed. Its `validFrom` is the entry's
`date` -- the one thing known about when it became true -- and its
`validUntil` is open. Its only link is `derived_from`; what it is `about` is
not guessed.

Without a model, extraction says so and does nothing. Writing and reading the
journal never depend on it.

`validFrom` / `validUntil` exist because knowledge expires. A preference was
true from a date and may stop being true; without a window the system would
keep asserting it forever.

---

## Question

**Is** something you ask the system about your own data, on purpose: you
say you are asking. A sentence is never guessed to be a question -- in doubt
it is a capture, because a capture mistaken for a question would be lost.

**Is not** a capture, and not a conversation. One question, one answer; a
follow-up is asked again in full.

A question is never stored, and neither is its answer. An answer can always
be asked for again, and one that was kept could be cited by a later answer
-- the system quoting itself instead of your data. An answer never becomes a
memory.

### Answer

**Is** a set of **statements**, each one a claim with its **citations**.

**Citation** -- what a statement rests on: a record, named by its reference
(`task_…`, `journal_…`, `memory_…`), or a **computed figure** -- a number the
system derives, such as net worth at a month-end or a month's spending. Not
`source`: `source` is who created a record, a citation is what a claim stands
on. A statement citing nothing, or citing something the system was not shown,
is left out, and the answer says something was.

An answer does no arithmetic. A total, difference, average, rate or
comparison exists only as a computed figure; one the system did not compute
is not stated, and the model is told to say what the items say and stop. The
profile -- who you are and what today is about -- is citable too. A citation
id is a record reference, `profile`, or a figure id; one shaped like none of
them is dropped before the context is even consulted.

**Computed figure** -- a number a screen already shows, computed by its one
implementation in `lib/domain/derive/` (rule 6) and handed to the model as a
citable item of type `figure`, so the number in an answer is the number on
the screen. A number is built for a screen first, and only then can an answer
cite it: the context calls the same derivation with the same arguments the
screen calls, adds no arithmetic of its own, and a number no screen shows is
no figure. Its id is `figure:<what>:<period>[:<detail>]` -- colon separated,
never a record reference -- and names its period as an explicit month
(`2026-09`), a day, or a fixed window (`30d`), never "now" for a month. Its
content says what the number is, for which period, its value, and in words
how it counts ("a refund reduces it", "an account with no balance is left
out, not zero"). Where a screen shows "--" there is no figure: an unknown is
omitted, never written as zero. A figure carries no labels and opens the
screen that shows it. It does not repeat a record: the record stays an item
of its own.

| Figure id | What | Opens |
| --- | --- | --- |
| `figure:net-worth:now`, `:change-30d`, `:change-1y` | net worth as of today and its two changes | Finances |
| `figure:net-worth:<YYYY-MM>` | month-end net worth (the running month is today's), with the change on the month before | Finances |
| `figure:income:`, `spending:`, `left:`, `fixed:`, `variable:<YYYY-MM>` | the month's flows | Finances, that month |
| `figure:savings-rate:<YYYY-MM>`, `savings-rate-12m:<YYYY-MM>` | the month's rate, and the 12 months ending with it -- or, as the card shows it where a percent says nothing (no income, or below −100%), what was saved and why (`savingsReading`, ADR 0059); none with nothing in or out; with a target savings rate set, whether each meets it | Finances, that month |
| `figure:income:`, `spending:`, `left:`, `savings-rate:<YYYY>-ytd` | today's calendar year to date, as the year reading shows it (`calendarYearFlows`): from January or "tracked since" to today's month; the rate with whether it meets the target and, when not, what would have had to be left | Finances, the year |
| `figure:tag:<YYYY-MM>:<tag key>`, `figure:tag:<YYYY>-ytd:<tag key>` | one tag of today's month or of the year to date (`tagFlows`): spending, income and movements; the year's also its totals over all time and its first and last day. The key spells the tag in the characters an id allows, anything else as `_<hex code point>_` | Finances, that period, the tag selected |
| `figure:category:<YYYY-MM>:<line id>` | one line of the category table, as the screen lists it: total, share (none where the screen shows "—", ADR 0059), change on the month before (`lineChanges` -- the context's alone, the screen shows none, ADR 0057) | Finances, that month |
| `figure:investments:now` | what the holdings cost, are worth and earned today (`investmentReturns`, ADR 0051): cost, value, profit or loss and its share, after tax, realised by sells, the change since the last price day, what was left out | Finances |
| `figure:investments:<YYYY>-ytd` | the holdings' year to date, money put in or taken out not counted, and its share of the money at work | Finances |
| `figure:habit-streak:now` | the current streak | Habits |
| `figure:habit-completion:30d` | completion, perfect days and days recorded over 30 days | Habits |
| `figure:habit-rate:<habit id>:30d` | one habit's rate over 30 days, paused days left out, with how many were paused and the misses by the reason given | Habits |
| `figure:health-calories-avg:30d`, `health-protein-avg:`, `health-carbs-avg:`, `health-fat-avg:` | averages over the recorded days of the Health window | Nutrition & Health |
| `figure:weight:latest`, `figure:weight-change:30d` | latest weight and its change | Nutrition & Health |
| `figure:calories:today`, `protein:`, `carbs:`, `fat:` | today's totals | Nutrition & Health |
| `figure:goal-progress:<goal id>`, `figure:goal-slip:<goal id>` | an open goal's progress (the one stored on the goal) and the period it has slipped to | Goals, that goal |
| `figure:mood-avg:30d`, `figure:energy-avg:30d` | the average mood, and the average energy, over the 30 days ending today, each with how many days it rests on (the Review screen's figures, `readingSummary`); no figure for one that no day in the window was given | Review, this week |
| `figure:time:30d`, `figure:time:30d:<area>` | the time declared over the 30 days ending today, with how many declared days it rests on and the time by area, and one figure per area that had time (the Review screen's figures, `timeByArea`); no figure when no day in the window was declared, a zero when the declared days had nothing | Review, this week |

Finance figures follow "tracked since" exactly as the screens do: only the
months on offer, the history and the 1-year change as the Finances screen
shows them. Spending per person, a line's average month and gain or loss per
holding are not figures: no screen shows the first and the last, and the
average is not one yet. Spending per tag is, for today's month and the year
to date only (ADR 0046).

A citation opens what it cites. The context decides where, from the record --
never the model: a task in its panel over Today (`/?task=`, ADR 0074), a goal on Goals, a journal entry on
its day, a memory on the day of the entry it was drawn from, a transaction and
an account on Finances, a completed review on its week of the Review screen
(`/review?week=`; an unfinished review is not sent), a meal on its day of Nutrition & Health
(`/nutrition?day=`, only while that day is inside the Health card's window).
A record with no screen of its own -- a capture, a person, a balance, an
event, the profile -- expands in place, showing its content.

One fact is cited once. A record filed from a capture is cited as the
record, carrying the capture's sentence; a capture that filed nothing is
cited as the capture. A memory that only repeats its capture's sentence is
not a citation of its own.

The past is citable as the past. A memory past its `validUntil`, or one
nobody confirmed, is what you *used to* hold or what is *unconfirmed* --
never what is true now. A done task or goal, an archived account or habit,
is cited as done or archived, and an open task chosen for a day that has
passed as **overdue** -- a label derived from `isOverdue`, never stored. A
deleted record is gone and is never cited.
Events are the dated timeline: when something happened, citable. What an
event's payload holds is not shown to the model beyond vocabulary and counts:
a deleted capture's event keeps its sentence, and that is the one thing a
deletion must not leave readable.

An answer may be **not in your data** -- a real answer, not a failure. With
no model there is no answer at all, and the system says so: nothing rule-based
can answer a question honestly.

When the archive is too large to ask over whole, old detail is shown as its
computed figures, and the answer says what was summarised. Nothing is left
out silently: a record missing from what was asked over would make "not in
your data" a lie. "Too large" is measured on what is sent to the model
(`limits.contextMaxChars`, kept under 90,000 tokens so a question never
crosses Haiku 5.5's 100K-token price step -- ADR 0030; the demo data is a
fifth of it),
and what is **summarised** is only ever transactions: a month's transactions
are replaced by that month's monthly figures (income, spending, what is left,
the rates, fixed and variable, the category lines), oldest month first, until
what is sent fits. Three rules bound it:

- The newest `limits.contextRecentMonths` (3) months that hold transactions,
  up to today (a month after today is not recent and holds no slot), are never
  summarised: recent detail is what "this month" questions need.
- A month with no monthly figure is never summarised -- one before "tracked
  since" (ADR 0025), or after today -- because nothing would stand in for its
  transactions: that would be the silent loss. A transaction that was
  summarised has no id in the context, so a citation of it is dropped like
  any id the model was not sent; the month's figures are what an answer cites.
  Such months stay in full even when older than the ones that were summarised.
- Nothing else is cut. No trimming of memories, journal, events or figures.

The context says what it did (`summarised: { before: 'YYYY-MM' }`: every month
before `before`, the first month listed in full after the summarised ones, or
null) and so does the answer: "Transactions before June 2026 were read as
monthly totals", also under a "not in your data". When months before "tracked
since" stay whole although they are older, "before" alone would claim too much,
so the context carries `since` too (`{ since, before }`, the months from
`since` up to `before`) and the answer names the range: "Transactions from March
2026 to May 2026 were read as monthly totals". The model is told the same, and
told never to say that nothing happened in those months.
If it is still too large once everything that may be summarised is, the
question is asked over **part** of the archive (ADR 0070). The parts are a
closed list, `CONTEXT_PARTS`: `life` (everything that is not money), `money`
(accounts, net worth, a month's totals), `categories` (a month's totals by
category and tag), `transactions` (the single movements) and `investments`
(trades, prices, the investment figures). The small model chooses the parts
from the question alone -- none of the data is sent to choose -- and, when
the question names a period, the months: of what belongs to a month, only
those months are read (the newest `limits.contextRecentMonths` when it names
none). What was **read** goes with the answer, and with "not in your data":
"Read only: tasks and days. Months: September 2026 to November 2026." In the
Telegram chat it is said in Italian and only with "not in your data"
(ADR 0072). What was not read is unknown, never absent.

When no part can be chosen, or the chosen parts do not fit either, the
question is refused (the **too-large** outcome) and is not asked: an honest
"too large" is better than an archive cut silently. With no model there is
nothing to refuse: that answer is no-model, first.

---

## Search

Finding again what you wrote or said (ADR 0087): the journal, memories,
captures, tasks, reviews, goals, appointments and people. A **query** is
words; each must **begin** a word of the record, capitals and accents aside
("caffe" finds "Caffè", "corn" finds "cornetto"), all of them, in any
order. What a record says is fixed per kind in `lib/domain/search.js`: a
task's title and note, a person's name, organisation and note, a review's
three answers and its lever. Results are listed **newest day first** --
the day an entry is for, a capture was said, a review's week began, any
other record was made -- at most `limits.searchResults`. Nothing is stored
for it but the SQLite index, which is rebuilt from the records. Movements
have their own search on Money (ADR 0058).

## Event

**Is** something that happened, at a time. The timeline is a query over these.

**Is not** the truth about state. An event points at the canonical entity
through `subject`; `payload` carries only what has no entity of its own, such
as a failed sync.

**Has** `type` (from `EVENT_TYPES`), `at`, `date`, `subject`, `payload`.

`review.completed` is written once, when a review is first completed; its
subject is the review (see Review).

`experiment.declared` and `experiment.closed` are written once each, when an
experiment is declared and when a review closes it; their subject is the
experiment, and `experiment.closed` carries its verdict (see Experiment).

`date` is stored alongside `at` so a timeline can be queried by day without
every reader re-deriving it — and re-deriving it in the wrong timezone.

Append-only. Nothing edits an event.

---

## Task

**Is** a commitment, almost always owed to someone.

**Is not** a calendar event, and not a diary entry. It is the single entity
behind both the `task` and the `people` capture destinations: both file a
task, linked with `involves` to the person the sentence names (see "Naming a
person" under Person), and neither ever creates a person. There is no
separate "CRM item", and no CRM screen: every open task is listed in
Today's Commitments, and a task's panel opens over Today (ADR 0074).

**Has** `title`, `note`, `band`, `bandSetOn`, `temperature`, `tags`,
`position`, `completedAt`.

**Bands**, most urgent first: `today`, `week`, `later`. Bands and not due
dates, because dated lists rot — everything slips and rescheduling becomes a
second job. A band answers the only question actually asked: how soon?

**`overdue` is not a band.** It is derived:

```
isOverdue(task, today) = band === 'today' && bandSetOn < today && !completedAt
```

`bandSetOn` is the day you chose the band, and it is what makes this work
without introducing due dates. Choosing a band resets it — even the band the
task already has — so moving something out of the overdue column does not
snap it straight back, and choosing `today` again for an overdue task
recommits it: "yes, today, really". Only `today` can go overdue: a `week`
task never promised a day.

**A `today` task may be promised for a day ahead** (ADR 0073): a capture
that names one -- "tomorrow", "on Saturday" -- files the task with
`bandSetOn` set to that day. `promisedDay(task, today)` is that day while it
is still ahead. Until then the task is not due today and not late, and waits
in the week column (within six days) or in later; on its day it is a `today`
task like any other, and after it, overdue. Still not a due date: choosing a
band clears it, and there is nothing to reschedule.

**Tags are yours**, free-form and never a closed vocabulary: stored trimmed,
lowercased and each once, so "Billing" and "billing " are one tag.

**Transitions**
- Created in `today`, `week` or `later`. The store rejects `overdue` on
  create — being late is something that happens to a task, not a way to be
  born.
- Completing sets `completedAt` and writes a `task.completed` Event, once.
  It does **not** delete: the weekly review is made of exactly this
  material.
- Reopening clears `completedAt` and writes nothing: it corrects a
  completion, it is not something that happened to you.
- Deleting removes the task and its links, and nothing else — a capture
  that produced it keeps its sentence and its memory entry, and with no
  produced record left it can be refiled from the capture log again.

`position` orders a task within its band and is what dragging sets. It is the
third sort key, after band and temperature, for the three tasks the morning
shows.

---

## Appointment

**Is** a thing happening at a specific day and time, from a capture with an
explicit date and time or from a synced external calendar. Home's "Needs
you" lists today's that have not started yet (see Home); no screen lists them
by week since the Calendar card left Home (ADR 0040).

**Is not** a `Task`: a task is a commitment with a band, never a due date,
because dated lists rot. An appointment is exactly a due date — that is what
puts it on the calendar and not the task list. It is also not an `Event`: an
event is a past-tense record of something that already happened, and an
appointment is usually in the future.

**Has** `title`, `date` (day key), `startTime`, `endTime?` — both `HH:MM`,
24-hour, no timezone, the same posture `lib/domain/dates.js` takes with day
keys — `calendarLabel` (free text, not a closed vocabulary: an external
calendar's name is not ours to constrain), `note` (yours; a sync never sets
it, the same posture a `Transaction`'s `note` takes), `confirmed` (a
boolean, true unless a sync dropped the appointment from the source but kept
it for its `note` or a link — see "Ownership on re-sync" below), plus the
four fields every canonical entity carries (`id`, `createdAt`, `updatedAt`,
`source` — this last one the closed `SOURCE_KINDS` list, same as everywhere
else, answering who created the record: `'capture'` for one filed from a
capture, `'integration'` for one a sync wrote). `origin`, an
`ExternalOrigin | null`, is set only by a sync — the same shape `Transaction`
and `FinanceAccount` already carry, with `externalId` inside it (the iCal
`UID`, plus the occurrence's `date` for a recurring series — the key a
re-sync matches against), not a field of its own.

**From a capture**, the classifier recognizes `appointment` only when the
text carries an explicit date *and* an explicit time — one without the other
falls through to whatever destination would otherwise have matched (usually
`task`), same as any other capture that names no destination clearly. The
rule-based fallback (no model configured) understands Italian only —
weekday names, `oggi`/`domani`/`dopodomani`, and an `alle HH[:MM]` time; the
model, when available, resolves the same in any language, given today's
date. The capture route writes the `Appointment`, an `about` link back to
the capture (the same shape `task`/`goals` get), an `appointment.created`
event (`EVENT_TYPES`), and — when the text names an existing `Person`, see
"Naming a person" under Person — an `involves` link from the appointment to
that person.

**From a sync**, `lib/integrations/google-calendar/` (kind `calendar` in
`INTEGRATION_KINDS`) parses the iCal feeds of `GOOGLE_CALENDAR_ICAL_URL` --
one or more, read as one run (ADR 0097) -- and expands recurring
events over `limits.calendarWindowDays` (14 days from today). Only
`npm run sync:calendar` calls it — never a request handler (ADR 0010) — and
only that path ever reads `env.calendarIcalUrls`. An all-day or multi-day
event is skipped and logged, never forced into `date` + `startTime`; a
recurring event's occurrence gets its own `externalId`
(`<UID>#<occurrence day key>`), matching ADR 0014's rule for a recurring
series. An occurrence the series excludes (`EXDATE`) or the source marks
cancelled (`STATUS:CANCELLED`, on an occurrence or on a whole event) is not
written, so it is treated as dropped. An occurrence replaced by an event of
its own (`RECURRENCE-ID`) -- moved or retitled -- is written as the
replacement has it, under the `externalId` of the occurrence it replaces, so
your note follows it to its new day. Every run writes one `appointment.synced` event (`EVENT_TYPES`),
`payload` carrying `written`/`skipped` counts — once per run, not once per
record, the way a run reads as one line on the timeline rather than a burst
matching however many appointments it touched. `SyncState`
(`lib/store.js`'s `getSyncStates`/`updateSyncState`) is the complementary
record: what the *last* run did, kept current rather than appended to.

**Ownership on re-sync** (ADR 0014), extending the split ADR 0009 uses for
imported transactions: `title`, `date`, `startTime`, `endTime` and
`calendarLabel` belong to the source and are overwritten on every sync,
through `upsertAppointmentByOrigin` — never a plain `updateAppointment` with
a full row, the same rule ADR 0009 states for `upsertTransactionByOrigin`.
`note` and any `links` belong to the user; `updateAppointment` is the only
path that can touch them, and a sync never calls it for either. When a
previously-synced appointment's `externalId` is absent from a fresh sync
*and* its `date` falls inside the window this run actually asked the source
about, it is deleted — unless it carries a `note` or a link, in which case
`confirmed` is set to `false` instead and the record stays. A later sync
that sees the same `externalId` again sets `confirmed` back to `true`,
undoing the flag without ever touching the `note` or the links themselves.
An appointment whose `date` has simply aged past the window, or sits beyond
it, is left alone either way — this run never asked the source about it, so
its absence proves nothing.

**All-day and multi-day events are out of scope.** Neither fits `date` +
`startTime`; a sync skips them and logs what it dropped rather than forcing
them into a shape that misrepresents them.

---

## Person

**Is** someone tasks can be owed to, with enough context to prepare a call.

**Is not** a contact book. No pipeline, no deal, no stage.

**Has** `name`, `organization`, `kind`, `note`.

**Created by you, never by a capture** (ADR 0018). A capture only links a
person who already exists; a name it does not recognise links no one rather
than becoming a person, so a misspelling never becomes a duplicate. You add
one from the task panel's Person field — "Add '<name>'" — with the name alone;
organization, kind and note stay empty until you fill them.

**A task involves at most one person.** Choosing a person replaces the
`involves` link; clearing it removes the link. Neither touches the task, so
neither locks the capture it came from — which also means an Undo or Refile
of that capture takes the person you chose with it, and a Refile links
whoever the sentence names.

**Relations** tasks link to a person with `involves`. `getTasksForPerson()` in
the store is the named operation for the grouping view, so no component ever
writes that join itself.

**Naming a person.** A capture that links a person decides who the same way
on every path: the person the sentence names most completely — the most of
their name's leading words, as whole words and in any case. "Marco Rossi"
beats "Marco"; a first name alone counts for anyone who has it. A tie links
no one — a first name two people share, a one-word name that is also someone
else's first name, two people named in full — because a guess must never tie
a record to the wrong person. A name never matches inside another word
("Ann" is not in "annual").

---

## Goal

**Is** a promise you made yourself.

**Is not** a measurement, and this distinction is the entire reason goals are
stored on their own and never inside a daily log. "I read today" belongs to
today and resetting it tomorrow is correct. "Sign the contract this week" does
not stop existing on Monday morning. Attach a goal to a period and Monday it
silently disappears — not deleted, just stranded in last week where you will
never look. The damage is worse than a bug because it does not look like one:
it looks like a fresh start.

**Rule: goals never reset on their own.** You close them or you remove them.
No calendar logic ever acts on a goal, and none must. `horizon` is a label
you chose, never an expiry. The calendar may only *describe* a goal — see
Slipped.

**Has** `name`, `kind`, `horizon`, `horizonSetOn`, `done`, `progress`,
`targetDate`.

`horizon` is a closed vocabulary, `GOAL_HORIZONS` in `personalos.config.js`:
`week`, `month`, `open`, in that order on the Goals card and screen.

`horizonSetOn` is the day you chose the horizon: set when the goal is made,
reset when you change its horizon to a different one. Changing the horizon
is making the promise again, so its age starts over (ADR 0021).

A goal made from a capture gets the horizon `week`; you change it on the
Goals screen. The classifier does not read a horizon from the sentence.
Dragging a goal to another group on that screen is the same act as choosing
its horizon in the panel -- the same write, so its age starts over too; an
open goal moves, a done one does not (ADR 0054).

**Slipped** — an open goal past the calendar period its horizon named: a
`week` goal from the Monday-to-Sunday week after the one in `horizonSetOn`,
a `month` goal from the next calendar month. Shown as the period it is in
("2nd week", "3rd month"); an `open` goal never slips. Derived, never stored,
and it changes nothing about the goal. Not the same as a task's `overdue`,
which applies only to the `today` band and counts days.

A `targetDate` in the past is shown in the warning style and changes nothing
either.

**Done** closes a goal and the timeline hears it once, as `goal.completed`.
**Reopen** puts it back and writes no event — a correction, not something
that happened, as for a task. A done goal is reopened before it is edited.

`kind: 'project'` is how a goal becomes a container for other work, with tasks
linked by `belongs_to`. Deliberately not a separate entity: a project is an
objective with children, and a second collection would earn nothing.

`progress` is a manual fallback: whole numbers, `target` at least 1,
`current` at least 0 and allowed past the target. Reaching the target does
not close the goal — you do. When a goal is linked to something countable,
progress should be derived instead; nothing links one yet.

---

## Review

**Is** what you wrote about a week, and nothing else (ADR 0034). One review
per `(period, from)`: `period` is a closed vocabulary, `REVIEW_PERIODS` in
`personalos.config.js`, today only `week`, and `from` is the day key of the
period's first day -- a Monday for `week`.

**Is not** a report. The week's figures (habits, intake, spending, what was
closed) are derived when the review is read and are never stored in it, or
the record could disagree with the days it describes. The words are the only
thing that is yours to lose, so they are the only thing stored.

**Has** `period`, `from`, `answers` (`worked`, `heldBack`, `change`, each a
string, possibly empty), `lever`, `completedAt`, and the usual `id`,
`createdAt`, `updatedAt`.

**The week's figures** are one derivation, `weekFigures` in
`lib/domain/derive/week.js`: it takes the inputs the screens already read and
the week's Monday and today, and composes the existing habit, task, goal,
nutrition and finance derivations -- spending uses the month's own rules
(transfers and not-counted rows out, refunds reducing). The week containing
today is *in progress*: every figure covers Monday up to today and the result
says so. A figure with nothing behind it is `null`, never 0 -- no day given a
mood means no mean mood, a week with no counted transaction means no spending
total. A habit with no scheduled day in the week is left out.

**The lever** is the one sentence you decide to carry into next week, shown
where you look at the day. It is part of the review that wrote it: it is not
a task and not a goal, and nothing completes it.

*Where it is shown*: Home's "Worth noting", first ("This week's lever: …"),
linking to the review that set it. This week's lever is derived
(`lastWeekReview` in `lib/domain/derive/review.js`), never stored: it is the
`lever` of the **completed** review whose `from` is the Monday before this
week's Monday. A lever set on Sunday shows from Monday; an unfinished review's
never shows; an empty one is none. While last week's review is absent or
unfinished, Home's "Needs you" links to it (`/review?week=<monday>`). Loading
Home reads the saved review and nothing else. `Profile.focus` is no longer
shown on Home (ADR 0040).

Answers and lever have length limits, `limits.reviewAnswerMaxLength` and
`limits.reviewLeverMaxLength`. An answer or the lever may be empty.

A review is made, or merged into, by a single save of any subset of the
fields; each field is written on its own inside the serialised write, so two
saves a moment apart both land. `from` must be a Monday and not after the
week containing today: nobody reviews a week that has not started.

**Completing** sets `completedAt` once and the timeline hears it once, as
`review.completed`, in the same write. A later correction changes
`updatedAt` and writes no event. There is no reopen. **Deleting** removes
the review; its event stays, because the week was closed whatever became of
the words.

A citation of a review opens `/review?week=<monday>`.

---

## Habit

Ticked in Today's check-in and **read in Review** (ADR 0076): the summary,
the list with each schedule and the heatmap where a missed day takes its
reason sit under the week, at `/review#habits`. "The Habits screen" below is
those cards; `/habits` redirects to them.

**Is** something you do on set days of the week — every day unless you say
otherwise — configured in the profile, not in code.

**Is not** a number of times per week. "Gym three times a week, any days" has
no day on which it is missed until the week is over; a habit is measured one
day at a time, so it names its days: Monday, Wednesday, Friday.

**Types** `check` (done or not) and `counter` (counted against a target).
The type is chosen once and **never changes** (ADR 0016): a check's history
is booleans and a counter's is numbers, so flipping it would not convert the
days already logged, it would reinterpret them. Change what you track by
archiving the old habit and adding a new one.

**Is ordered by its place in the list.** `profile.habits` is an array and
that array is the order — there is no `position` field the way a task has
one (ADR 0016). Reordering sends the whole order, which must be an exact
permutation of what the store holds.

**Is active over periods**, not flagged archived or not (ADR 0015). A period
is a half-open day-key range, `{ from, to }`: active from `from` up to but
not including `to`. Periods are ordered oldest first, non-overlapping, and
only the last may be open (`to: null`). "Archived" is derived — no open
period — the same shape `overdue` already takes. Archiving closes the
current period at today; restoring opens a new one. The gap in between
belongs to no period, so it never counts and is never mistaken for missed.

**A period carries its days and its target.** Each period names the weekdays
the habit is expected on (at least one; all seven by default) and, for a
counter, the target it is measured against. Changing either closes the current
period and opens a new one, so a past day is always measured against the
schedule and the target it had — never against today's (ADR 0029). A change
counts from today, like archiving and restoring; a second change on the same
day amends the period opened today rather than leaving an empty one behind,
and changing it back that day leaves the habit as it was that morning.
Restoring reopens with the last period's days and target; a habit is restored
first and changed after, never both in one write.

Three words for a habit on a given day:

- **Active** — inside one of its periods: the habit exists and is not
  archived.
- **Scheduled** — active, and the day's weekday is one of that period's days.
- **Day off** — active but not scheduled. Not the same as **inactive**
  (outside every period): on a day off the habit exists, it is simply not
  expected.

**A habit is measured only on the days it is scheduled.** Completion, perfect
days, rates, the summary and the streak all ask "was it scheduled?", never
just "was it active?". A habit ticked on a day off — the gym on a Tuesday — is
recorded and shown, because it happened, but counts toward nothing: it neither
raises a rate nor makes up a missed day.

**Archiving keeps the history.** A habit counts, everywhere a habit number is
computed, only on the days it was scheduled: nothing before its first period,
nothing in an archived-then-restored gap, nothing on a day off, everything
else. Nothing is deleted.

The **streak** counts backwards over consecutive days with at least one
*scheduled* habit completed. A day with nothing scheduled is skipped — it
neither extends nor breaks the streak — and so is a day on which every habit
scheduled was **paused** (a skip reason, below). A day still in progress does not break it —
breaking a streak at 00:01 would be punishing someone for waking up. It
is counted over the last 365 days, one window shared by every screen that
shows it, so the Habits screen and an answer can never disagree — the
Habits screen's thirty-day window does not cut it down (ADR 0017).

The **thirty-day summary** on the Habits screen averages completion over the
days that were *recorded*, and counts perfect days out of those same days —
an unrecorded day is not a zero, and averaging one in would make a week you
forgot to tick look like a week you failed. A day no habit was scheduled on is
left out for the same reason (ADR 0017). **Days recorded** is the honest
denominator alongside it: how many of the thirty days there is anything to
average at all. A day holding only a skip reason is recorded: it was
answered.

### Counted from a time area

**Is** a check habit whose day is answered by the day's declared time, not by
a tick (ADR 0039): the gym, counted from Training. The habit names the area in
`countedFrom`, one of `TIME_AREAS`, on a check only -- a counter's day is a
count, and time says only whether. A habit ticked by hand has no key.

**Is not** a link. Rule 5 is about relations between entities; this is the
habit's own configuration, like its type or its days, so it is a field on the
habit in the profile, validated at the store boundary (`requireHabit`).
Several habits may be counted from one area.

**Its day is derived, never stored** (rule 6): `habitValueOn(habit, log)` in
`lib/domain/derive/habits.js` is the one reading of a habit's day, and every
reader goes through it -- the rate, the heatmap and its rate, completion, the
streak, the summary, the week's figures, Home's habit figures, the check-in
and the question context. On a day whose time is declared:

- **kept** when the area has more than zero minutes;
- **not kept** when it has none -- "nothing to declare" included -- a miss
  with no reason, unless a skip reason was given (which still counts as it
  does for any habit, `paused` leaving the rate).

On a day whose time is **not declared** it is **not recorded**, as an
unanswered habit is. A day whose time is declared counts as recorded for a
habit counted from it (`isRecorded(log, habits)`). A tick the day already held
from before the habit was counted from time is history and still keeps that
day: pointing a habit at an area reads every day from its time, earlier ones
too, but never unticks what was ticked.

**Is never ticked by hand.** `logHabitValue`, a day's `habits` patch,
`habit.set` (`PUT /api/habits/log`, the Habits screen, the model's
`file_actions`) are refused with the sentence `countedFromRefusal` says --
"Gym is counted from Training time, not ticked: declare the day's Training
time instead". The model is told such habits apart, never as habits to tick,
and a request for one drawn from an open answer is dropped. A skip reason is
still given to it, from the Habits screen's heatmap or the check-in's sheet,
on a day the time does not keep it; time given to the area later drops the
reason, as a tick does.

Set when a check habit is added or edited on the Habits screen ("Counted from
time on", `—` for none), through `POST /api/habits` and `PATCH
/api/habits/<id>` with `countedFrom` (null takes it back to ticked by hand).

### Skip reason

**Is** why a scheduled habit was not kept on a day, from a closed list:
forgotten, too heavy, skipped on purpose, paused (ADR 0037). It belongs to
that habit on that day, and it is what tells "could not" from "chose not to".

The list is `HABIT_SKIP_REASONS` in `personalos.config.js` -- `forgotten`,
`too-heavy`, `on-purpose`, `paused`, each with the label the screens show --
checked by `isHabitSkipReason` (`lib/domain/habit-skip.js`). A reason lives on
the day's log under `skips`, by habit id; a habit with no reason has no key.

**Only `paused` takes a day out.** A paused day is not in the habit's rate
and, when every habit scheduled that day is paused, the streak skips it like a
day off. The other three are misses: they count as scheduled days not kept,
and are reported by their reason.

`setHabitSkip({ date, habitId, reason })` gives a habit's day its reason, or
clears it with `reason: null`. It refuses a future day, an unknown habit or
reason, a day the habit was not scheduled -- under the period that day had
(ADR 0029) -- and a day it was complete (`takesSkipReason`); a clear is always
allowed. It writes no event: like mood, a reason is a reading of the day. A
value that makes the day complete clears its reason -- `logHabitValue` and
`updateDailyLog` both -- so a reason is never left beside a day kept.
Archiving a habit keeps its reasons, as it keeps its values. Set through
`PUT /api/habits/skip` with `{ "date", "habitId", "reason" }`, and from the
Habits screen's heatmap: a past day scheduled and not kept opens a popover
with the four reasons.

### Rate

**Is** a habit read over a span: of the days it was scheduled, how many it
was kept -- "5 of 6 this week" (ADR 0037). `habitRate` in
`lib/domain/derive/habits.js` returns `kept`, `scheduled` (scheduled and not
paused), `rate` (`kept / scheduled`, **null** when nothing was scheduled --
unknown, never 0), `paused`, and `missed` by reason, where a scheduled day not
kept with no reason given is `unrecorded`. A habit is read by its rate before
the global streak: Home's habits tile and "worth noting" read it (see
Home), and the Review screen's habit rows are this rate, paused days left out of the
"x / y" and the misses named by reason.

The heatmap's rate (`ratesByHabit`) is the other reading, unchanged in kind:
how full the recorded scheduled days were on average, a counter at half its
target counting half. It shares the days that count -- a paused day is left
out of it too -- and with no day to rest on it is null, shown as "—".

---

## Daily Log

**Is** one calendar day of measurements, keyed by day key.

**Is not** a place for anything that must survive the day.

**Has** `date`, `habits`, `skips`, `meals`, `measurements`, `notes`, `mood`,
`energy`, `time`. `skips` is the day's skip reasons by habit id (see Habit);
a log never given one reads back `{}`, with no migration, and
`updateDailyLog` does not take it.

`mood` and `energy` are the day's two readings, below. Each is canonical, a
reading of the day rather than something that happened in it, and not a
Measurement -- so setting one writes no event (ADR 0035). A future day is
refused. A log never given one has no key for it and no migration adds one:
every read of a log fills in `null`. They are set through
`PUT /api/days/<day>` with `{ "mood": 4 }`, `{ "energy": null }` or both, which
touch nothing else on the day; `updateDailyLog` takes neither.

`date` is `YYYY-MM-DD` **in the user's timezone**, produced by
`lib/domain/dates.js` and nowhere else (ADR 0005). A day that was never
written to reads back as an empty log rather than as missing, so callers can
tell "you recorded nothing" apart from "outside the window".

### Mood

**Is** how the day felt, a whole number from 1 to 5 given by you, or `null`
when not given (ADR 0037). It took the place of the day's single rating (ADR
0035): schema v21 renamed every stored `rating` to `mood`, so a rating already
given is a mood. Set by `setDayMood`.

### Energy

**Is** how much you had to give that day, on the same scale as mood, given by
you, beside mood and independent of it (ADR 0037). Set by `setDayEnergy`.
Asked and optional: a day is filled without it (ADR 0104).

Both are read on one scale, `limits.dayReadingMin` to `limits.dayReadingMax`
in `personalos.config.js`, checked by `isDayReading`
(`lib/domain/day-readings.js`). Neither is ever read off the journal by a
model.

### Time

**Is** how the day's time went, declared by you in the evening against a
**time area** -- one of a short, closed list of things your time goes to --
in half hours (ADR 0037). `null` means **not declared**; an object of minutes
by area means **declared**, an area with no time having no key, so `{}` is
"declared, nothing" -- an answer, distinct from not having answered.

**Is not** measured from a screen or a calendar, and not a timesheet: an
evening's honest guess, never a stopwatch.

The areas are a closed vocabulary, `TIME_AREAS` in `personalos.config.js` --
`work`, `projects`, `training`, `refereeing`, `gaming`, each with the label the
screens show -- validated at the store boundary (`isTimeArea`,
`lib/domain/day-time.js`). Minutes are whole steps of `limits.timeStepMinutes`
(30), from 0 to `limits.timeAreaMaxMinutes` (a whole day) per area
(`isTimeMinutes`). Like mood, time is a reading of the day: setting it writes
no event, a future day is refused, a log with no key reads back `null`, and
`updateDailyLog` does not take it.

- `setDayTime({ date, area, minutes })` sets one area, **absolute** -- a retry
  never doubles it -- and declares the day if it was not; 0 removes the
  area's key and leaves the day declared.
- `declareNoTime({ date })` declares a day not declared yet as `{}`; a day
  already declared is left alone, so it never wipes minutes.
- `clearDayTime({ date })` takes the day back to not declared.

`PUT /api/days/<day>` takes `{ "time": { "work": 90 } }` (each area named is
set), `{ "time": {} }` (nothing to declare) or `{ "time": null }` (clear),
beside mood and energy, checked whole before anything is written. The
check-in's time row offers a − / + stepper per area, saved together with
"Save time", and "Nothing to declare".

What a span adds up to is derived, never stored (`lib/domain/derive/time.js`):
`dayTimeTotal` and `timeByArea`, which count only declared days -- a day not
declared is unknown, not zero; a day declared with nothing is a zero.

**Study is part of Projects** (ADR 0039). It was an area of its own until
schema 23, whose migration added every day's `study` minutes to `projects`
(capped at a whole day) and removed the key; a day declared with study alone
stays declared. A kept `time.set` on `study` is history: its line says what
was said, and its undo is locked as changed since.

An area's time also answers the habits **counted from** it (see Habit): a
time write drops the skip reason of a habit it now keeps.

---

## Nutrition

**Is** the meals of one day, inside that day's log.

A **Meal** belongs to the day it was eaten, not the day it was said: "last
night I had pizza", said at nine in the morning, is yesterday's dinner. It
arrives from a capture — the capture bar or the Nutrition card's own box,
which is a capture already filed as `nutrition` — so the sentence behind it
is never lost. One capture files one meal: "yogurt for breakfast and pasta
for lunch", said once, is one meal; said twice, it is two.

A meal's time is when it was eaten. Said with no time, a meal eaten now takes
the moment it was said; a meal moved to another day with no time said has an
**unknown** time, never an invented one.

Calories are **normally** the macros, at 4 kcal/g protein, 4 carbs, 9 fat —
normally, not always: alcohol carries about 7 kcal/g and is none of the
three, so a beer's calories are more than its macros explain. Calories are
therefore a number of their own. Change a macro and calories recompute
locally with the formula — where an exact formula exists, the formula beats
the model every time — but a model estimate is allowed to differ from it.
Change calories and only calories change: the macros stay as they were.
The formula needs all three macros: filling in one macro of a meal whose
others are still unknown, or clearing one, leaves calories as they were.

A meal's numbers can be **unknown**: said with no model available to
estimate them, a meal is still filed, by name, with no numbers. Unknown is
not zero — the same posture an account with no observation takes. A day's
total and the averages count only meals with numbers, and say how many had
none.

`estimated` marks a model guess and clears on any value corrected by hand —
filling in the numbers of a meal that had none is a correction too. Deleting a
meal asks first, and the capture that produced it keeps its sentence.

The Nutrition card is today. Past days, and correcting a meal on one, belong
to Health, on the same screen.

There are no macro targets: the day is measured against `calorieTarget`
alone, and protein, carbs and fat are plain grams until you set a target for
them.

---

## Health

**Is** the last `healthWindowDays` (30) daily logs, aggregated, plus the
measurements in them. Almost entirely a view.

**Averages divide by recorded days only.** A day with no meals is a day you
did not record, not a day you did not eat. Counting it as zero would make
every skipped day flatter your deficit, and the card would congratulate you
for the days you ignored it. The same holds per number: a day whose meals
all lack calories is not recorded for calories, though it may be for a
macro one of them has. The functions return how many days each number
counted, so the figure carries its own reliability.

**Today is not averaged.** It is shown in the table, labelled, but the
averages cover the window's days before today: an unfinished day would pull
the month down every morning. See
[ADR-0020](decisions/0020-health-averages-only-finished-recorded-days.md).

### Measurement

**Is** one number you reported about yourself, inside the log of the day it
was taken. **Has** `metric`, `value`, `unit`, `recordedAt`, `createdAt`,
`updatedAt`.

`metric` is a closed vocabulary, `MEASUREMENT_METRICS` in
`personalos.config.js`. Today it holds only `weight`, in `kg`. A metric is
added there when there is a sentence or a source that produces it, not
before.

A weight arrives from a `health` capture that names one -- by the model, or
with no model by a number followed by "kg" -- and belongs to the day it was
taken, like a meal: "weighed 74.2 yesterday" is yesterday's. `recordedAt` is
when it was said for today's weight, and unknown (`null`) for one moved to
another day; the day is the log it sits in. Only 20 to 300 kg is believed;
a number outside that is dropped and the sentence is kept.

Several weights on one day are all kept; the day's weight is the one filed
last. The trend is the latest weight minus the first in the window, shown in
a neutral colour: without a goal, nothing says which way is good.

A weight is corrected from the capture log, not edited: Undo removes it,
Refile into `health` files one.

---

## Finance

Read on the **Money** place, `/money` (ADR 0075; the screen was named
Finances, at `/finances`, which still redirects). "The Finances screen" below
is that place.

Four entities, and the split between them is the most important thing in this
section.

### The stock and the flow

**Net worth cannot be derived from transactions alone.** Transactions are a
flow; net worth is a stock. A cash balance could be derived from transactions
only with a known opening balance and complete coverage — and an investment
changes value when the market moves and *no transaction happens at all*, and a
pension or a property never appears in a transaction list in the first place.

So: balances are **observed**, flows are **recorded**, and the observation
anchors the value (ADR 0024). **Between two balances, an account valued by
balance follows its movements:** on date D it is worth its latest balance on
or before D, plus every movement on it dated after that balance and on or
before D -- `amount` where it is the transaction's account, `-amount` where it
is the counter account. A balance includes the movements of its own day; a
balance typed later is a reconciliation point that absorbs anything forgotten
before it. With no balance on or before D, the account is unknown, however
many movements it has. A not-counted movement moves the balance too. The
value is dated by the later of the balance and the last movement counted; of
two balances on one day, the one recorded last counts.

### FinanceAccount

**Is** where money sits. `kind` is `cash`, `investment`, `asset` or
`liability`, and net worth is `cash + investment + asset − liability`.

**Valuation** says how an account is worth what it is worth, chosen when it
is created (`ACCOUNT_VALUATIONS`):

- **`balance`** -- cash, a pension fund, a property, a debt: you record what
  it is worth on a date (a FinanceObservation).
- **`units`** -- a **holding**, such as an ETF or a crypto asset: you record
  **Trades**, and its value on a date is the units held then times the latest
  price on or before it, rounded half up to the cent once for the holding.
  Derived, never stored. Before its first trade it is unknown.

**Tax class** says how a holding's gain is taxed (`TAX_CLASSES`, ADR 0083):
`standard`, at 26%, or `government_bonds` -- BTP and the like -- at 12.5%.
Every account has one, `standard` by default; only an investment may be
anything else. It is set from the holding's panel and is yours even on a
synced account: no sync writes it. A holding's "after tax" is net of its
own rate; the totals say one rate only when every holding shares it.

Only an investment chooses; cash, an asset and a debt are always `balance`.
The choice is fixed once the account has a balance, a trade, a price or a
transaction, so its history never changes meaning underneath it -- and so is
its kind, which decides what the sign of a balance and of a movement means: a
**liability** counts a movement the other way, so money landing in a debt
reduces what is owed. A holding ignores transactions entirely: a transfer
into it lowers the cash account, and the holding stays valued by its trades
and prices. An account has one answer to
what it is worth: a balance on a `units` account and a trade on a `balance`
account are both refused.

**A synced account belongs to its source, except its name** (ADR 0031). An
account with an `origin` was created by a sync, one holding per security,
found by `(origin.source, origin.externalId)` -- the ISIN -- and never adopted
from a hand-made account. Its kind, valuation and currency are the source's;
the name is yours and survives the next sync. Its trades, prices and
balances are read-only -- the store refuses to type, correct or delete one --
and Finances marks them "from <source>". **A `demo` origin does not make an
account synced**: the seed's sample accounts carry one, but their rows are
yours to type, correct and delete, and the sync-only store writers
(`upsertTradeByOrigin`, `upsertSyncedPrice`, `upsertSyncedBalance`,
`replaceSyncedTrades`) refuse them. One predicate decides, `isSyncedAccount`
in `lib/domain/origin.js`.

**Archiving is a day.** An account you closed is archived: `archivedOn` is
the day, and it leaves the account table and today's net worth while keeping
its balances. It still counts on every earlier day it had a value, so closing
a loan never raises last year's net worth. Restoring clears the day. Like a
habit's periods (ADR 0015), the day is what keeps archiving from rewriting the
past; a flag could not say which days the account was open.

**A quiet account is folded, not archived.** In the Net worth card's table,
an open account worth zero or unknown with nothing recorded on it -- a
movement on either end, a balance or a trade -- in the last
`limits.financeQuietAccountDays` (90) days up to today folds under "N more
accounts" (`quietAccounts`, ADR 0048): it still counts, and is one click
away. The selected account is always shown.

**The accounts table reads by kind** (ADR 0049): Account and Value, the
value last, in sections -- cash, invested, other assets, debt
(`accountSections`) -- each with its subtotal, which is the allocation bar's
amount for that part, a debt as what is owed; a kind with no value at all is
unknown, not zero. The table says once when its newest value is from ("Last
updated 17 Nov"). An account whose value is older than
`limits.financeStaleAccountDays` (35) days is **stale** and says "since
2 Jan" after its name (`accountStaleSince`); an unknown one is never
stale.

**Each part of the allocation bar says what it is made of** (ADR 0053): the
part and each of its legend's items show, on hover, focus and a tap, its
amount and its accounts with their values, largest first
(`allocationAccounts`, read from the same sections, so the accounts add up
to the part). An account with an unknown value is left out and counted
("1 account with no value, not counted"); one worth exactly zero makes up
nothing and is not listed.

**Deleting is for a mistake.** It removes the account with its balances and
every link to them, after a confirmation. An account that transactions belong
to cannot be deleted -- money that moved is never lost -- and is archived
instead. A synced account (one with a source's origin) cannot be deleted
at all -- the next sync would create it again; archive it. The store refuses,
and the panel shows no Delete.

**Everything is EUR.** An account, a balance -- and every other amount in
finance -- in any other currency is refused at the store
(`FINANCE_CURRENCIES` in `personalos.config.js`), until exchange rates exist:
euros and dollars must never be added as if they were the same.

### FinanceObservation

**Is** what an account was worth at a moment, according to somebody.

**Has** `accountId`, `kind` (`balance` or `position`), `amount`, `currency`,
`date`, `observedAt`, `origin`.

A balance can be corrected (amount and date) or deleted; the history follows,
because it is derived from the balances. With no balance left, the account is
unknown again.

An account with no observation is **unknown**, never zero. Treating it as zero
would quietly understate the position and nothing would say so.

**The sign of an observation is meaningful.** A cash, investment or asset
observation is signed: an overdrawn current account is a negative balance, and
it lowers net worth. A liability observation is the **positive amount owed** --
written the way you would say it -- and is subtracted; a negative one is
refused, so a sign typo cannot turn a debt into an asset. A provision you owe,
such as tax set aside, is a liability.

### Trade

**Is** a buy or a sell on a holding.

**Has** `accountId` (an account valued by units), `date`, `direction` (`buy`
or `sell`, `TRADE_DIRECTIONS`), `units`, `price`, `fee`, `currency`, `origin`.

**A synced trade is the broker's.** A trade with an `origin` was reported by a
source, not typed: the source owns every field of it, `upsertTradeByOrigin`
matches it on `(origin.source, origin.externalId)` so the same trade is
updated, never added twice, and it is not corrected or deleted here -- the
store refuses, and Finances marks it "from <source>" without Correct or
Delete. A hand-typed trade has `origin: null`, and `createTrade` is refused
on a synced account: a typed trade there would survive the next sync and miscount
units. A synced trade is refused, like
a hand-typed one, when it would leave the holding below zero units on any day.

**A merger or a transfer is a sell and a buy** (ADR 0031). The broker's
`SWAP_OUT` and `TRANSFER_OUT` become a sell, `SWAP_IN` and `TRANSFER_IN` a
buy, at the amount the broker reports over the units, fee 0 -- even when the
units only change custody, so a holding's units match the broker's on every
day. A merger takes all of the old holding's units out and puts the new
fund's in on the same day. The value can be a cost rather than a market
price. A cancellation pair (`is_cancellation` and the row it undoes) writes
nothing; a synced trade the broker no longer reports as settled is removed on
the next sync, with a warning. A synced holding that reaches zero units is
**archived on the day of the trade that emptied it** (`archivedOn`, read by
anything that prices it: no price after that day), and restored when units
come back -- only if the sync archived it: a holding a hand archived while it
still held units (units on its `archivedOn` day are not zero) stays archived,
and its trades and prices keep syncing. A holding that would still go below zero units after the whole
run's trades is left alone with a warning.

**A holding ends when its units arrive at a synced broker** (ticket #219, ADR
0031). The one-off DEGIRO import writes a holding per ISIN, origin
`{ source: 'degiro', externalId: <ISIN> }`, whose trades are read-only like a
synced broker's. Units that left DEGIRO for Scalable are a sell with no order
id: the import gives that sell Scalable's arrival day and value (the
`TRANSFER_IN`), so the DEGIRO holding ends the day the Scalable holding
begins and the units count once on every day. A change of exchange (a sell
and a buy of the same units on one day, no order id) and zero-value
bookkeeping rows that net to zero are skipped; a position DEGIRO closed at
zero value (a delisting) is a sell at the last chart price, with a warning.

**The Scalable sync writes a holding's trades as one set**
(`replaceSyncedTrades`): below zero is judged once after all of them, a trade
the broker stopped reporting is removed, and an unchanged one is left alone.
A single order is priced at its market valuation over its units with its fee
beside it (the broker's amount already includes the fee); a savings plan at
its amount over its units, fee 0; both rounded half up to the cent, so
`units x price + fee` can be a few cents off the broker's amount (ADR 0031).

`units` is an integer count of 10^-8 units, so a fraction of an ETF or of a
coin is exact; `price` (per whole unit) and `fee` are integer minor units. A
trade's price counts as the holding's price on its date, so a monthly
purchase keeps the holding current with no extra typing. A fee is what you
paid, never what the holding is worth. A trade that would leave the holding
with fewer than zero units on any day is refused; a day is settled whole.

A hand-typed trade can be corrected (any of its fields but its account) or deleted, under
the same rule: deleting or reducing a buy that a later sell depends on is
refused.

### Price

**Is** what one unit of a holding was worth on a date, typed when there was
no trade to say so -- a holding not bought in months is not valued at an old
price.

**Has** `accountId` (an account valued by units), `date`, `price` (minor
units per whole unit), `currency`.

A holding is valued at the latest price on or before the date, from either a
trade or a Price; on a date with both, **the Price wins**. The account table
shows the date of the price in use, so a stale holding shows its age, and the
value stays flat between two prices -- nothing invents a movement you did not
record. One Price per holding per day: recording a second for the same day
corrects the first. A price before the first trade values nothing; a holding's
history starts at its first trade.

**A synced price is the broker's.** On an account with an `origin` (a synced
holding) the store refuses to type, correct or delete a price; only the
sync's own `upsertSyncedPrice` writes there, still one per holding per day.
Finances marks them "from <source>" and offers no edit. A hand-made holding
is unchanged.

**A synced holding is priced by its broker.** Each Scalable sync writes
today's quote and one price per month-end since the holding's first trade
(the last chart point on or before the month-end, in `USER_TIMEZONE`); an
archived holding is priced only up to its archive day. A second run corrects
a day, never adds one, so a holding with no trades for months follows the
month-end prices instead of staying flat. A security the broker has no chart
for keeps its trades and gets only today's quote, with a warning.

### What a holding earned

What the spreadsheet it replaces showed for each investment, and for all of
them (ADR 0051), derived by `investmentReturns` in
`lib/domain/derive/investments.js`, never stored. A holding is an account
valued by units; an investment valued by balance has no trades to cost and
is in none of these figures, which say so.

- **Cost basis** -- what the units held today cost, at the **weighted
  average cost** (`averageCost`, the broker's "prezzo medio di carico"): a
  buy adds its units times its price plus its fee; a sell takes its units
  out at the average cost of the units held, rounded half up to the cent.
  A day is read whole, its buys before its sells. Trades that sell a unit
  never bought -- which the store refuses -- leave the cost unknown.
- **Value** -- the holding's value today, `accountValueOn`: the same number
  as the accounts table.
- **Profit or loss** (gross, "P/L") -- value minus cost basis, and its share
  of the cost basis. Unknown when the value or the cost is: a holding with no
  trade is left out of the totals and named, never counted as zero.
- **After tax** -- the gain less `limits.financeCapitalGainsTaxPercent`
  (26%, Italy's), on each holding on its own; a loss is not reduced, and does
  not lower the tax on another holding's gain. Every holding takes the one
  rate: a holding cannot say yet that it is a government bond (12.5%,
  `limits.financeGovernmentBondTaxPercent`, claimed).
- **Realised** -- what every sell to date made: its units times its price
  less its fee, minus the cost of the units it sold. Apart from the profit or
  loss, which is on the units still held. A holding archived -- sold
  completely -- counts only for this.
- **The change since the last price day** -- the units held today at
  today's price against the price in use on the last day before the newest on
  which any open holding has a price (a trade's or a Price). One day for
  every holding, so the rows add up. Not "today": the broker sync writes a
  price on each day it runs and one per month-end (ADR 0031), so the screen
  names the day ("since 14 Nov"). A holding first bought after it is left
  out and counted.
- **The year to date** -- the value now, less the value at the end of
  31 December (nothing, for a holding first bought this year, whose year
  starts at its first trade), less the money put in since -- each trade's
  money as Income & spending's invested counts it (`tradeCash`, under
  `periodInvested`). Its share is of the **money at work**: the value at the
  start plus each sum put in, less each taken out, weighted by the share of
  the period it was in (the modified Dietz return). A holding archived with
  units still held has none.

The Net worth card shows it in three places: one line under the Invested
section's head (cost, profit or loss and its share, the change since the
last price day), a holding's signed share after its name, and the
**Investments** fold under the accounts table -- every holding with its
cost, value and profit or loss, the totals, and the rest in words. A
holding's panel shows all of it for that holding, to the cent.

**A Trade is not a Transaction.** It changes what you hold, not money in or
out. The cash that paid for a buy -- a transfer from a cash account, never
spending -- belongs to the transactions piece.

### Transaction

**Is** money moving.

**Has** `date`, `amount`, `currency`, `description`, `accountId`,
`counterAccountId`, `categoryId`, `notCounted`, `countedOver`, `tags`,
`note`, `origin`.

**Tags** are the user's own labels -- a trip, a project, "work expenses
2026" -- free text, stored trimmed, lowercased and each once, as a task's.
A movement has one category and any number of tags; Finances reads spending
by tag (see The month's flows, By tag).

**The amount is signed from `accountId`'s side** (ADR 0023): negative when
money left the account, positive when it came in. Zero is refused. **The
category's kind decides** whether money is income or spending (#137): in a
spending category a negative amount is spending and a positive one (a
refund) reduces it; in an income category a positive amount is income and a
negative one (a chargeback) reduces it. Uncategorised money counts by its
sign. A refund **paired** with its purchase counts in the purchase's
category instead, whatever it carries itself (Refund, ADR 0055).

**Two zones of ownership, and getting this wrong is the classic sync bug:**

| Owned by the source | Owned by you |
| --- | --- |
| date, amount, currency, description, accountId, origin | categoryId, counterAccountId, notCounted, countedOver, tags, note, links |

`upsertTransactionByOrigin()` rewrites the left column and never touches the
right one. That is what lets you recategorise a transaction inside PersonalOS,
or recognise it as a transfer, and re-run the import tomorrow without losing
the work.

Neither account may move after the day it was archived; the day itself is
allowed, so an account can be emptied the day it closes.

**Counted over** (`countedOver`, ADR 0052) is the months a movement is *for*,
when that is not the month of its date: a salary for September to November
paid at once in November, a year's insurance paid in January. `{ from, to }`,
two months, both included, `from` not after `to`, at most
`limits.financeCountedOverMaxMonths` (24); null -- the default -- is the month
of its date. Yours: set through the transaction's route -- the movement's
panel no longer sets it (ADR 0059) and says in one read-only line what a
movement already spread is counted over -- and kept by every re-import. **The date never moves**: balances, net worth and the list by date
follow the day the money moved. **Only the flows read it**: income and
spending divide the amount equally over those months in whole cents, the
cents left over one each to the earliest months, so the parts add up
exactly (`splitEvenly`, `countedParts`). On a transfer or a movement not
counted it changes nothing: they are in no flow.

### Statement

**Is** a bank's or a card's export of an account's movements, imported by
`npm run data:import-statement` (ADR 0041). **For an account that has
statements, the statements are its transactions** (ADR 0037): a spoken
expense is for cash and accounts without one, and the dry run lists any
movement on the account, in the statement's range, that did not come from a
statement, so a month is never counted twice.

- **One product, one account.** A file that holds several products -- a
  Revolut export's current account, savings and deposit -- has an account per
  product, each named on the command line; a product with no account named
  is refused, listing the products found. The account is found by name, or
  created as `cash`, valued by balance, with no origin: it is yours, the
  statement only feeds it, so you can still type a balance on it.
- **A movement's origin** is `{ source: 'statement', externalId, detail }`.
  The **externalId** is `<account id>:id:<bank id>` when the file gives the
  bank's id for the movement, and otherwise `<account id>:<hash>`, the hash
  of the timestamp (or the day, when the bank gives only a day), the signed
  amount, the bank's raw text for the row and an **occurrence index** among
  otherwise identical rows of the account -- so two identical coffees on one
  day are two movements, and stay two on a re-import in any order. A fee
  charged on a row is a movement of its own, `<that id>:fee`. Re-importing
  the same or a later, overlapping export writes only what is new or
  changed; a bank that rewrites a past row's text makes a new movement, and
  the report counts the imported movements its range no longer has.
- **The bank's detail** -- its own category and subcategory, the merchant, the
  counterparty, the movement type, the value date, a card's foreign-exchange
  fee and cashback -- is kept on the origin's `detail`, flat text, for
  categorising. It is the source's: a re-import rewrites it with the rest of
  the source's zone, and never touches yours.
- **Fees.** Revolut's `Costo` (a currency exchange's fee, the tax withheld on
  interest) is a movement of its own beside the amount, since the two are
  categorised differently, and the running balance is after both. A card's
  foreign-exchange fee and cashback are not applied -- nothing in the file
  says whether the amount already includes them -- and the dry run prints
  their totals.
- **The opening balance.** A statement with a running balance makes the
  balance before its first movement known: unless a balance already anchors
  the account before the file starts, the import records it, dated the day
  before the first movement, so that day's movements count on top of it (ADR
  0024). A statement with no running balance leaves a new account
  **unknown** until you record a balance -- the dry run says so and how.
- **The balance check** compares the file's last balance with the account's
  value after the import, from `accountValueOn`, and prints both and the
  difference. Neither is ever adjusted to match.
- **Dates.** A movement is dated by the day the bank shows it started -- the
  local time in the file, which has no zone -- not the day it completed: the
  day it started is the day the money was spent.
- **The running balance follows the bank's booking order**, which is not
  always the order the movements happened: Revolut's `Saldo` follows
  completion (the file's own order), so a card payment started on day 1 and
  completed on day 2 sits in the chain where it completed. The chain, the
  opening balance and the check walk that order; the opening balance is
  dated before the earliest movement, so it plus every movement is the last
  balance. A file newest first is read backwards, several rows of one day
  included.
- **A balance column may hold float noise**, `1011.5899999999999` or
  `-4.547473508864641e-13` for a zero: it is rounded to the cent, exponent
  notation included. An amount is never read in exponent notation -- it is
  what moved, not noise -- and a sign that disagrees with the file's own
  direction column (`Entrata` positive, `Uscita` negative) blocks.
- **A card that exports JSON** -- Bybit's -- is converted first, by
  `npm run data:convert-bybit`, into the `card-normalised` CSV the import
  reads. The conversion keeps the merchant identity: a movement at a
  timestamp an earlier converted file already has takes that file's
  merchant, so a raw name and a cleaned-up one never make two movements.
- **A line that cannot be read blocks the write**, and while one is there the
  dry run computes no opening balance and no check: the line would be
  missing from the chain and the sum, and a difference printed without it
  would be wrong. At most ten blocking lines are printed, then how many more.

### Ledger

**Is** the movements you kept by hand before PersonalOS -- a spreadsheet of
rows with your own `categoria > sottocategoria`, a note, a project tag and
whether the row counted in spending or income -- read from its CSV export by
`npm run data:import-ledger` (ADR 0042). It is **the meaning, not the
money**: where an account has statements, the ledger only describes them;
where it has none, it is the source.

- **On an account with statements** each ledger row is **matched** to the one
  statement movement it describes -- the same account, the same signed
  amount, dated within a window (3 days by default), one to one, same-day
  matches first -- and gives it its category, note, tag and not-counted flag,
  **each only where still empty**: what you set in the app is never
  overwritten. A row that matches nothing is listed, never imported: on that
  account the statement is the transactions, and an imported row would count
  the money twice. Its opening balance rows are ignored; the statement knows
  better.
- **On an account without statements** -- cash in hand, a bank with no export
  -- the ledger is the source: each row is a transaction with origin
  `{ source: 'sheet', externalId: <ledger id> }`, its description the
  ledger's note (or the subcategory), and its `saldo_iniziale` rows are one
  opening balance, dated the day before its first movement (ADR 0024). A
  transfer between it and an account with statements is carried by the
  statement row's counter account; when that row is not found, the ledger
  writes this account's **leg** (not counted, no counter account), and a later
  run that finds the row removes the leg. Its balance and its spending and
  income after the import must be the ledger's, or the write is refused: the
  ledger is its source.
- **Categories** come from the ledger's tree, two levels, found by name under
  the same parent or created (see Category). A top-level category is income
  when the rows the ledger counted under it are money in and never money
  out. Money in the ledger counted as income but filed in a spending category
  is a **refund** here: spending and income are each that much lower, and the
  report says by how much.
- **A payment to a broker** keeps its category and is not counted: it is
  neither spending nor a holding's trade, which the broker sync owns (ADR
  0031).
- **The totals check** prints spending and income per account as the ledger
  counted them against what PersonalOS computes for the same days after the
  import, and the difference -- never adjusted to agree. On an account with
  statements, the statement movements the ledger never described count
  there, uncategorised, until they are categorised.

### Categorising

**Is** filing the statement movements nothing has described yet, by
`npm run data:categorise` (ADR 0043), in two steps: **proposing** writes a
review file and nothing else, **applying** writes what the reviewed file
decides. The model, when asked, only proposes.

- **Open.** A statement movement with no category, no counter account, and
  counted. Only open movements are proposed for and only open movements are
  filled: one you categorised, made a transfer or took out of the totals is
  yours, and is left alone. A note or a tag is never touched.
- **Merchant key.** What groups movements: the statement's merchant (a
  card's), else its counterparty (a bank's), else the description --
  lower case, accents, a payment processor's prefix ("PAYPAL *"), every word
  holding a digit, a bank's "pagamento pos" and trailing reference words and
  month names removed. One shop is one key across months. A **group** is the
  open movements of one key and one direction, money out or money in.
- **A transfer between your own accounts** is proposed for two open
  movements on two different cash accounts, of exactly opposite amounts,
  dated within two days, matched one to one, same day first. A movement with
  more than one equally good partner pairs with none, and is listed as
  ambiguous; a card's own row, and a movement whose bank type names a card
  payment, a refund, a fee, interest, a tax, a salary, an exchange or cash,
  never pairs. Accepted, both rows are not counted and neither has a counter
  account -- the representation of a transfer whose two ends are statement
  rows (Ledger, ADR 0042). A false transfer hides real spending, so a doubt
  pairs nothing.
- **A refund** is proposed for an open movement of money in on a cash
  account (ADR 0082): the purchase of the same merchant key, money out, not
  a transfer, within 90 days before it, with at least its amount not
  refunded yet; the one it gives back whole first, then the nearest day, a
  tie proposing nothing. Accepted, the two are paired (Refund, ADR 0055);
  a paired refund is not open, since it counts through its purchase.
- **A rule** is what the movements already categorised say about a key:
  when every one of them has the same category, it is proposed for the key's
  open movements, in either direction, and "not counted" with it when every
  one of them is. A key whose categorised movements disagree proposes
  nothing and is listed with its categories.
- **The review file** is a CSV, one row per proposed transfer, refund and
  group, with what the row is, the proposal and where it came from
  (`transfer`, `refund`, `rule`, `model` or nothing), and a `decision` you edit: a category path
  (`Parent > Child`), the same with ` (not counted)`, `not counted`, or
  nothing to skip; a transfer row takes `transfer` or nothing, a refund row
  `refund` or nothing. Applying needs
  only the file and the data: a group row fills every open movement of its
  key and direction now, those imported after the file was made included.

### Transfer

**Is** a transaction with a `counterAccountId`: money moved between two
accounts you own. The counter account receives `-amount`. It is the one that
saves you from a wrong number -- it is neither income nor spending, and
counting it doubles your monthly total -- so every aggregation excludes it,
and it carries no category. A transfer from an account to itself is refused.
Choosing a counter account for a movement turns it into a transfer and clears
its category.

**When each end has a statement row** -- money moved from one bank to another,
both exporting -- the two rows are two movements, each moving its own
balance, and both are **not counted**; neither takes a counter account, or the
other balance would move twice. When only one end has a row -- cash taken out
to an account the ledger feeds, or a card topped up whose statement lists only
spending -- that row is the transfer, and its counter account receives the
money. The table of cases is in ADR 0042.

### Default account

**Is** `profile.defaultAccountId`: the account a finance sentence that names
no account is filed on (ADR 0026), chosen in the Finances screen's Settings,
under Manage. It must be open and valued by balance; archiving, deleting or revaluing
that account clears it. Unset, the money is kept as a
proposal that asks for the account on Home (ADR 0100).

### Refund

**Is** money coming back into a spending category: a positive amount filed
there, which **reduces that category's spending** rather than counting as
income. A returned order is not money earned. Its mirror is a chargeback, a
negative amount in an income category, which reduces income.

**A refund paired with its purchase** (ADR 0055) says which purchase it gives
back for: a `refund_of` link from the refund to the purchase -- never a field
on either, and never a deletion: the statement is the source, the balances
must still reconcile, and a re-import would bring a deleted row back. The link
is yours (ADR 0023): the movements' ids are stable, so a re-import keeps it.

- **What may be paired** (`refundRefusal`, refused by the store whenever the
  pair is made and whenever either end is corrected or re-imported): the
  refund is money in on a cash account, the purchase money out; neither is a
  transfer; one currency; the refund is not dated before the purchase. The
  same account is not required -- a refund can land elsewhere. A refund pairs
  with one purchase; a purchase may have several refunds (partial returns),
  which never come to more than it cost. Deleting either movement deletes
  the link.
- **How it counts** (`countedFlow`, the one reading every flow adds up): a
  paired refund counts where its purchase counts -- in the purchase's
  category, top-level and subcategory, or, the purchase being uncategorised,
  as uncategorised spending -- in the purchase's direction, so a refund of
  spending reduces spending and is **never income**. Its own category is
  left as stored and read by nothing while it is paired. It counts on **its
  own date** (or its own months, when it says it is counted over several),
  never the purchase's: a refund in November reduces November, even when the
  purchase is counted over months. A purchase not counted, or a transfer,
  takes its refunds out of every flow with it. Every reading agrees -- the
  month, the year, the twelve months, the columns, the circle, the lines,
  By tag, Home's and the review's week, the question context -- because each
  is handed the pairs (`refundPairs`) and reads the movement through
  `countedFlow`. Balances, the accounts table and net worth never read them:
  both movements really moved money.
- **How it is listed** (`listedTransactions`, `lineMovements`): side by side
  a refund and its purchase are noise. Unless `?refunded=show`, the
  Transactions card and the movements a line opens in place leave out a
  paired refund and a purchase all of which came back; a purchase partly
  refunded stays at **what is left of it**, "of 41.97, 2.62 refunded" after
  its description. A last quiet line says how many were left out, "3
  refunded movements hidden — show", the link keeping every other parameter;
  shown, a refund says "refund of <purchase>", a purchase "refunded" (or
  what came back) at its own amount, and "hide" replaces "show". In the
  Transactions card that line is part of its one service line (ADR 0058,
  "3 refunded movements hidden — show: refunded"), and the movement open in
  the panel is listed as itself even while the others are hidden. The cap and
  "and N more" count what is listed.
- **Pairing it** is the movement's panel's: on money in that can be a
  refund and is not paired, "Refund of…" lists the purchases it could give
  back for (`refundCandidates`): money out, not a transfer, dated at most
  `limits.financeRefundWindowDays` (90) before it and not after, with at
  least its amount not refunded yet -- the same account first, then the same
  merchant (`merchantKey`), then the nearest day -- the first
  `limits.financeRefundCandidatesMax` (20), saying how many more. A paired
  refund names its purchase, a link that opens it, and unpairs; a purchase
  lists its refunds, each unpaired on its own, and its net. Nothing pairs by
  itself: not an import, not `data:categorise`, not the model.

### Interest

**Is** what a deposit pays for the money in it: from a statement, a few
cents a day, and -- Revolut's `Costo` being a movement of its own -- the tax
withheld on it beside it, money out, `part: 'fee'` on its detail (Statement).
Each is an ordinary movement: filed, counted and listed by the same rules as
any other. Only the lists read it as interest (ADR 0056).

- **What is interest** (`isInterestMovement`, `lib/domain/derive/interest.js`):
  a movement from a statement (`origin.source` `statement`) whose bank's own
  movement type, the `origin.detail.type` the importer keeps, is one of
  `INTEREST_MOVEMENT_TYPES` in `personalos.config.js` -- the words a source
  uses for interest, compared ignoring case: today `Interessi`, Revolut's
  Italian `Tipo`. Closed: a bank with another word is added there and here.
  It is read, never written -- nothing is stored from it and the store refuses
  nothing by it -- so a word added applies to every movement already
  imported. The tax withheld on interest carries the same type, so it is
  interest's too; a currency exchange's fee is not. A movement typed by hand
  has no origin and is never interest, and repeated purchases at one
  merchant never carry the word.
- **How it is listed** (`foldInterest`, in `listedTransactions` and
  `lineMovements`): an account's interest movements of a month that count by
  their own date -- not a transfer, not marked not counted, not counted over
  months, not one end of a refund pair -- are **one row** when the list holds
  at least `limits.financeInterestRunMin` (3) of them: on the newest day,
  "Interest · 31 days" ("· 62 movements" after it when there are more
  movements than days), its account, and the net of what it folds. Each list
  folds what it holds: the Transactions card with nothing selected nets the
  interest and its tax; a line's list -- selected in the card, or opened in
  place -- holds only what the line counts, so the interest line's row is the
  interest and the tax's line its own. The cap and "and N more" count the
  rows as shown. The row's name, and a last quiet line "62 interest
  movements folded by month — show", list them one by one
  (`?interest=show`, kept with the other parameters), each opening its own
  panel; shown, the line says "… shown one by one — fold". In the
  Transactions card that line is part of its one service line (ADR 0058).
  The row is selected while it holds the selected movement.
- **Display only.** No figure reads it: the month, the year, the columns,
  the circle, the lines, By tag, the week, balances and net worth count each
  movement as they always did.

### The month's flows

The Income & spending section on the Finances screen (#137) reads a month:
income, spending and what is left; the **savings rate**, (income − spending)
÷ income, for the month and for the twelve months ending with it -- null
when income is zero or less, never 0% or −∞%; **fixed vs variable**
spending by each transaction's own category flag; and a table per kind of
category with each one's total (a parent's including its subcategories) and
its share of the month (the change from the previous month is the question
context's alone, ADR 0057). Uncategorised money is a line of its own.
Transfers and not-counted transactions are left out everywhere. All of it is
derived (`monthFlows`, `yearFlows`, `savingsRate`), never stored.
With no month in the address it **opens on the last whole month**, the one
before today's (`openingMonth`, ADR 0081) -- today's only when nothing was
tracked before it; the running month stays on offer.

**A savings rate is shown only where a percent says something**
(`savingsReading`, ADR 0059): the rate when there was income and, as
printed, it is −100% or above; otherwise **what was saved** -- income less
spending, signed, "−€ 250.00" -- when nothing came in or more than twice it
went out, where "−250%" would read as a measure and measure nothing; "—"
when nothing came in and nothing went out. Every place that prints a
savings rate asks it: the card's "Saved this month", "Saved over 12 months"
and "Saved in <year>", and the question context's savings figures. Home
prints none. **A line's share** (`lineShare`) is null -- "—" in the
breakdown -- for a net refund (a total below zero) and for every line of a
period whose spending or income is not positive; the lines beside a net
refund keep their share of the period's figure, so they can add up to more
than 100%.

**A month counts a movement in the months it is for** (ADR 0052): the month
of its date, or, when it is counted over several months, its equal part in
each of them. `countedFlow` gives a movement's parts and every reading by
months adds them up through `totalsOver` -- the month, the year, the twelve
months, the columns, the savings rates and the target, fixed and variable,
the lines, the circle, By tag's period figures, the question context's
figures. **A reading by days is by date** (`totalsBetween`): the week review,
Home's last week's spending and the import scripts' checks count a movement
whole on the day it moved, so a week and a month disagree about a spread
movement, on purpose.

**The card's head** (ADR 0053, amended; ADR 0060): right beside the card's
name, the **view**, a Circle / Columns segmented control of glyphs alone,
each named for a screen reader and in its title; on the right, the
**period** -- a Month / Year segmented control (`?period=year`) and its
stepper, the previous and next month (or year) on offer around the period's
select. **The card's body** (ADR 0053, amending 0050) is two columns,
stacked when the card is narrow: on the right, **always, the breakdown**
(below); on the left the chart the view picks, and under it the four totals
-- income, spent, invested, kept, one row each, two by two -- and the rest of
the summary. The circle is the default and never written; `?view=columns`
draws the columns, and the `?view=table` of ADR 0050 reads as the circle
(`financesView`).

**The circle** (ADR 0050): what came in is the whole, split clockwise from
the top into three parts (`flowCircle`), each part marked in its tone in the
ring and in the totals under it, income unmarked.

- **Invested** is money put into investments in the period, in cash
  (`periodInvested`): every trade dated in it, on any holding, a buy at what
  it cost -- units at its price, rounded half up to the cent, plus its fee --
  less every sell at what it brought back, less its fee. Read from the
  trades alone; a payment to a broker is a transfer or not counted (Ledger),
  so it is never counted twice. In the circle it is never below zero: a
  period that sold more than it bought invests nothing, and says how much
  more it sold. Drawn up to what spending left of the income; what it
  invested beyond that came **from earlier savings**, and is said.
- **Kept** is what neither took: income less spent less invested, never
  below zero. It is not **left** (income − spending): what was left is
  invested plus kept, and the savings rate is still left over income.
- **Spent** is the period's spending, drawn up to the income. Spending
  beyond the income -- **overspending** -- is an arc outside the ring in the
  danger tone, as a share of the income, a full outer ring past twice it,
  and always said in words: "Spent € X more than came in". Without income
  the ring is an empty outline; with nothing recorded and no trade, the card
  says so in one line.

Over time (ADR 0044), every number by the month's own rules -- one
implementation, `periodFlows` under `monthFlows` and `calendarYearFlows`:

- **The columns** (ADR 0053), the left chart's other choice -- the strip of
  bars that ran across the top of the card (ADR 0044) is gone. Money in is
  outlined and money out solid (ADR 0048); each column is focusable and
  shows its exact figures on hover, focus and a tap (a **tooltip**,
  `components/Tip.js`). In a **month**, one column per day (`dayColumns`):
  money out a solid bar on a scale from zero to the largest day's spending
  (`dayHigh`, a rent day as tall as it is), money in an outlined dot above
  its day, a mark not drawn to scale (`dayBars`; ADR 0053, amended) -- a
  payday would flatten days of tens to a pixel. **A day is marked** only
  when its income is at least 1% of the month's income
  (`limits.financeDayIncomeMarkPercent`), rounded up to a whole euro
  (`dayMarkFloor`), so a deposit's daily interest of a few cents is no mark;
  every day's income is in its tooltip whatever its size, and the card says
  once under the totals from how much a day is marked ("Income of € 49 or
  more is marked on its day, not drawn to scale.") -- nothing, when no day
  reaches it. A day still to come is empty, not zero.
  **A movement counted over several months has no single day**: a movement
  is on its day only when it counts whole in the month of its date, and any
  other part in the month -- of a movement spread over months, paid in it or
  not -- is on no day, said in one line under the columns, so the days and
  that line add up exactly to the month's totals. In a **year**, its twelve
  months (`yearColumns`, each read by `flowTrend`), income an outlined bar
  and spending a solid one on a scale from zero to the highest of either
  (`trendBars`, `trendHigh`), what was left a tick on the income bar, each month on offer a link that reads it, one with nothing
  counted an empty slot, one the year does not offer empty and no link. An
  old `?chart=` is ignored (ADR 0048): net worth over time is the Net worth
  card's line, below.
- **Movements without a category** (`uncategorisedCounts`): when the period
  has counted movements on no category -- the ones the Uncategorised lines
  hold -- one line at the top of the card says how many and links to review
  them, by direction (ADR 0048).
- **The breakdown** (ADR 0050), on the right whatever the chart: income
  first, then spending, with the composition bar above spending
  (`spendingParts`), each part showing its category, what it spent and its
  share of the period's spending in a tooltip (ADR 0053, amended), and
  opening its line in the spending table as the line's name does -- the
  same open state, so a second press closes it (ADR 0060). The summary
  -- income, spent, invested, kept, then the notes, the savings rates against
  the target, the shortfall, and one line splitting what was spent, "Of the
  € 751.41 spent: fixed costs € 227.94 · the rest € 523.47" (ADR 0060) -- is
  under the chart, on the left (ADR 0053). Each table's columns are the line, its Share ("—" where a
  share says nothing, ADR 0059), in a year
  its average month, and its amount, last, headed "Spent" or "Received" --
  **no comparison with the period before** (ADR 0057). **Which lines are
  listed** (`periodFlows`, ADR 0057): a spending line or subcategory only
  when it **holds a counted movement** in the period (`movements`, what
  `lineHolds` counts) -- not "a total other than zero": a purchase refunded
  in full nets to zero but happened, and is listed -- whatever the period
  before held; **every income category and subcategory, also at zero**, so
  each pay line shows in a month it paid nothing (an archived one only when
  it holds a movement); an Uncategorised line when it holds one. Nothing is
  folded. **A line's name opens its subcategories** when it has some listed,
  with what was spent in each, then -- when something is filed on the line
  itself -- **its own row, "No subcategory"** (`own`, `ownLine`), so the rows
  of an opened line always add up to it, and a link to the line's
  movements; **a subcategory's name, the own row's, and a line's without
  any, opens its movements of the period in place**
  (`lineMovements`, the rule `lineHolds` counts by): the day, the
  description, the amount signed as the Transactions card signs it, newest
  first, the newest `limits.financeListMax` and "and N more" linking to the
  line's listing. A movement counted over several months shows the month it
  counts in, its part and "2 of 3 · paid 15 Nov". An account's month of
  interest is one row of the line that counts it (Interest, ADR 0056). The
  own row holds only what is filed on the line itself (`lineHolds`), and its
  listing is `?category=own:<category>`, "Home with no subcategory".
- **A line's average month** (`lineAverages`) is the year's only: the line's total over the year's months on offer, a month with
  no movement counting as **zero** -- the month was tracked -- rounded to a
  cent; every line, subcategories and Uncategorised included. A month has no
  average (ADR 0050 removed the twelve months before it and the paired
  mark).
- **The year reading** (`?period=year`, `calendarYearFlows`): the selected
  month's **calendar year to date** -- its months on offer, from January or
  "tracked since" to December or today's month -- with the month's figures,
  tables, circle and savings rate ("Saved in 2026") over those months, and
  each line's average month, its lines listed by the month's rule over its
  months. A selected line lists the year's transactions.
  `yearFlows` is not this: it is the twelve months ending with a month, the
  "Saved over 12 months" rate.
- **The Transactions card** lists, with nothing selected, the period's
  newest `limits.financeListMax` (100) movements by date -- a month's as well
  as a year's (ADRs 0046, 0048, 0058) -- says how many more there are, and
  offers them all (`?span=all`, which with a tag means all of the tag's). A
  selected line or tag is listed whole:
  what its total counts in the period, so a movement counted over several
  months is listed in each of them (ADR 0052). A movement counted over months
  stays on the day it was paid, with a quiet "· counted over Sept–Nov". A
  movement's amount is signed from its account's side to the cent: "+" in
  the up tone for money in, "−" in the ink for money out; a movement not
  counted keeps its sign and is quieter; a transfer shows the amount moved,
  quieter, and names both ends. Dates never wrap. The card never scrolls
  sideways (ADR 0053): the date and the amount as wide as their text, the
  rest shared, and a narrow card drops the account, then the category --
  the description's title names both. A refund paired with its purchase and
  a purchase all of which came back are left out unless `?refunded=show`
  (Refund, ADR 0055). An account's month of interest is one row unless
  `?interest=show` (Interest, ADR 0056). **A movement not counted** -- in no
  total -- is left out with nothing selected unless `?uncounted=show` (ADR
  0058); a line or a tag never holds one, and a transfer not marked stays.
  **The movement open in the panel is never left out**, refunded or not
  counted. **One service line** under the list says all of it and offers
  each toggle inside it: "The newest 100 of 140 in March 2026 · 5 refunded
  and 12 not-counted movements hidden · 60 interest movements folded by month
  — show: all 140, refunded, not counted, interest"; what is shown is offered
  back ("hide: refunded", "fold: interest", "show: newest 100"); nothing when
  nothing applies.
- **A search** (`?q=`, ADR 0058, `lib/domain/derive/search.js`): the
  Transactions card's search field lists every movement of **all time** that
  matches, newest first, capped as a period is. A movement matches when
  every word of the search -- case and accents ignored -- is in its
  description, note, tags, category's or parent category's name, account's or
  a transfer's other account's name, or is an amount typed as a person types
  it ("12.50", "12,50", "250") equal to the movement's, either direction.
  Nothing is hidden or folded while searching; a refunded or not-counted
  movement keeps its mark. The head says "12 movements matching “lunch”" and
  links back to the period; a result opens its panel with the search kept. A
  selected line or tag wins over a search. The search is trimmed and cut to
  `limits.financeSearchMaxLength` (100) characters (`financesQuery`).
- **The composition** (`spendingParts`), above the spending table: one bar of the
  period's spending by top-level category and Uncategorised, each line's
  part of what the lines with money spent add up to -- a net refund has no
  part. The spending table is its legend: a line with a part carries its
  tone.

**The target savings rate** (`profile.financeSavingsTarget`, ADR 0045) is a
whole percent from 1 to 99, or none, set in Settings, under Manage. Each savings
rate the card shows -- the month's, the twelve months', the year's -- says
under it whether it **meets** the target, in words and a quiet dot (filled
when met, an outline when not). A rate meets it when the whole percent it is
printed as is at or above the target (`meetsSavingsTarget`): shown as 20%, it
meets 20. Where the card shows what was saved instead of a rate (ADR 0059),
money below zero is under the target and money saved with no income has no
verdict; with nothing in or out the rate is blank, and so is the comparison.
In the year reading, a missed target also says what would have had to be left of
the year's income so far -- the target's share, rounded up to the cent --
and how much more than was left (`targetShortfall`).

**By tag** (`tagFlows`, ADR 0046), a card of its own beside Income &
spending, reads the same period. Each tag with a counted movement in it,
largest spending first: its movements, what it spent in the period and over
all time, and its first and last day -- a trip rarely fits one month. A
tag's money is read by the month's rules (`countedFlow`, the one reading of
a transaction every flow adds up): transfers and not-counted movements left
out, a refund reducing spending, a movement counted over several months by
its part in the period -- whole over all time, its days the days it moved. **A movement with several tags counts under
each**, so tag totals do not add up to the period's spending. **Not there
when it has nothing to say** (ADR 0059): when the period holds no tagged
counted movement -- unless a tag is selected, when it stays and says the
period holds none, beside the list that clears it -- and never when no
movement has a tag. Selecting a tag (`?tag=<tag>`) lists the
movements it counts (`tagHolds`) in the Transactions card, of the period or,
with `?span=all`, of all time. One selection at a time: a tag clears a
selected line, and a line a tag.

### Not counted

**Is** a transaction with `notCounted: true`: money that moves a balance but is
neither income nor spending -- a friend paying back a loan, a deposit
returned. Every aggregation excludes it, the same as a transfer; unlike a
transfer, it has one end. A refund paired with a purchase not counted is not
counted either (Refund, ADR 0055).

**Amounts are integers in minor units** (cents). Floating point and money do
not belong in the same file. ADR 0009.

### NetWorthSnapshot

**Is** net worth on a date, with the components and the FX rates used.

**Is not written.** The monthly history and the 30-day and 1-year changes are
derived from the balances, trades and prices, which in one currency all still
exist (ADR 0022). The entity stays in the model for the day exchange rates
arrive: then a snapshot fixes the rates a past month was converted at, and
ADR 0008's exception applies to it again.

### The history

Month-end net worth for every month from the first balance or trade to today,
and its change from the month before -- derived, never stored (ADR 0022). It
has no card of its own (ADR 0047): **the net worth line** draws all of it.

**The net worth line** (`worthChart`, ADR 0048) is in the Net worth card,
under the headline, and compact on Home under the tiles. It covers every
month of the history (`worthMonths`) -- all tracked time, growing by itself
as months pass, whatever month Income & spending reads -- through net worth
at each month's end, today for the month still running (`worthTrend`). A
month-end at which no account had a value -- the only valued account
archived before it -- is 0 in the history, and **unknown** on the line: a
gap, never a zero (ADR 0046). Its scale runs from the line's lowest value to
its highest, not from zero -- a line is read by its slope, and from zero a
year of saving 5% is flat -- widened evenly to at least a tenth of the
largest value (`WORTH_MIN_SPAN`, `worthLine`), its bottom and top printed
beside it. It fits the width and never scrolls; few months carry a dot
each. On the Net worth card each month with a value shows its month, its day
and its net worth to the cent on hover, focus and a tap (ADR 0053); an
unknown month has nothing to show. Its month labels thin out (`worthTicks`): the finest of every month,
the quarters, the half years, each January and every second, fourth or
eighth January that puts at most 12 labels under a wide chart and at most
4 under a phone-width one, the year under each January and the first
label. The Net worth card prints under it the change over its whole span,
over 30 days and over a year. An
archived account counts, with its movements, on every day before it was
archived; between two balances a cash account follows its movements (ADR
0024), and otherwise a value stays flat between two balances or prices; a
holding starts at its first trade. An
account's **30-day change** is its value today minus its value 30 days ago,
blank when it had none then: a missing past is not a change from zero.

**Tracked since** (`profile.financeTrackedSince`, ADR 0025) is the day your
finance tracking started, set in the Finances screen's Settings, under Manage. Once
set, the history starts at the first month-end on or after it, the 1-year
change is blank when its start falls before that month-end, and the months Income &
spending offers start at its month. Trades before it still count toward a
holding's units -- they are only not drawn. Unset, the history starts at the
first balance or trade.

### Categories are yours

`profile.financeCategories` lives in the data file, like habits, because your
categories are yours. The template ships a demo set in the seed; it does not
ship your business.

### Category / subcategory

**Is** a bucket a transaction is filed in, at one of **two levels** (#136). A
top-level category has a `kind` -- `income` or `expense`, the closed
`CATEGORY_KINDS` in `personalos.config.js`. A **subcategory** has a
`parentId`, a top-level category, and takes its parent's kind: the kind is
stored on the top level only, because it can be derived, and so a child can
never disagree with its parent. A transaction may be filed on a parent or on
one of its subcategories.

**Has** `name`, `kind` (null on a subcategory), `parentId` (null at the top
level), `fixedCost`, `archived`.

Managing them is the store's (`createFinanceCategory`,
`updateFinanceCategory`, `deleteFinanceCategory`), never a profile patch, so
every rule meets every caller:

- **Two levels, never three.** A subcategory cannot have subcategories, and a
  parent that has them cannot become one.
- **A move never crosses kinds.** A subcategory moves under another parent of
  the same kind, so a move never turns spending into income. A top-level
  category with no subcategories can move under a parent of its kind, taking
  its kind.
  Promoting a subcategory to the top level is not offered.
- **The kind is fixed once in use** -- the category or a subcategory is
  referenced by a transaction -- so last year's totals never flip.
- **Archiving** takes a category, and a parent's subcategories with it, out
  of the pickers; its transactions and totals stay. Restoring brings it back.
- **Deleting** is for a mistake, and is refused while the category or a
  subcategory is in use; its unused subcategories go with it.
- A transaction's category must exist (ADR 0023).

### Fixed cost

**Is** a flag the user sets on a category, at either level: money filed
there was already committed before the month began -- rent, insurance, a
subscription. Fixed vs variable spending reads each transaction's **own**
category's flag, with no inheritance, so a parent with both fixed and
variable children is never misread. It is the user's decision, kept distinct
from the planned **Recurring charge** detection, which would infer
recurrence from the transactions themselves. The ledger import sets it on a
subcategory it creates that the ledger marks `ricorrente`, and never changes
it on one that exists.

The screen calls the two parts **fixed costs** and **the rest** (ADR 0060):
one line under Income & spending's summary, "Of the € 751.41 spent: fixed
costs € 227.94 · the rest € 523.47", where "fixed costs" shows in a tooltip
each marked category that spent in the period with its amount
(`fixedCosts`, adding up to `fixed`) and that a category is marked by its
Fixed box under Manage › Categories. The line is not there when nothing was
spent or none of it is a fixed cost (`fixedCostSplit`). The question context
keeps "fixed" and "variable" (`figure:fixed:`, `figure:variable:`).

---

## Integrations

**SyncState** records what an integration did last time it ran: `lastRunAt`,
`status`, `error`, `itemCount`. It exists so a Sources view can say when
something last synced — a net worth that has not updated in nine days but
looks current is the same lie as a classifier that silently fell back to
keyword rules.

Until a Sources view exists, **Finances shows the broker's staleness**: a
line under the net worth, "Scalable · synced N days ago", read from the saved
`SyncState` keyed `scalable` (`lib/domain/derive/sync-staleness.js`) and never
from the broker. It turns the warning colour after 9 days and, after a failed
run, shows the error beside the last successful run; with no run ever it is
absent. So `lastRunAt` of that SyncState is the last *successful* run: a
failed run patches only `status` and `error`.

**The Scalable sync** (`lib/integrations/scalable/`, kind `portfolio`, ADR
0031) reads the broker through its own CLI, `sc ... --json`, and writes one
holding per security with its settled buys and sells. Only
`npm run sync:scalable` calls it (`-- --dry-run` writes nothing) -- never a
request handler (ADR 0010) -- and it needs no credential in the environment:
`sc` keeps its read-only session in the Keychain. It reads everything before it
writes anything, so a failed run (an `sc` exit of 1, 10, 20 or 30, or output
that is not JSON) leaves the data as it was and records a failed SyncState. It
refuses while the seed's demo finance rows are present, and the first run that
creates an account backs the data file up.

**The broker's cash is one account** (ticket #217). The sync finds or creates
a `cash` account, "Scalable cash", valued by balance, with `origin { source:
'scalable', externalId: <portfolio id> }` -- found by origin, never adopted,
its name the user's after the first run. Each run records `cash_balance` from
`sc broker cash-breakdown` as that day's balance: one per day, a second run
the same day writes nothing (or corrects the day's figure in place if the
broker's moved), a later day adds a balance so the history follows
(ADR 0022, ADR 0024), and **a balance of 0 is recorded as 0** -- a known zero
is not unknown. Balances on that account are read-only: the store refuses to
type, correct or delete one (`recordObservation`, `updateObservation`,
`deleteObservation`); only the sync's `upsertSyncedBalance` writes there.
Cash *movements* -- deposits, interest, withdrawals -- are not synced; those
rows are left alone and listed as a warning.

**Each Wealth portfolio is one account** (ADR 0099). With `sc` v1.4.0 or
later the sync lists the managed Wealth portfolios (`sc wealth portfolios`)
and, for each one not cancelled, records the valuation of `sc wealth
overview` as that day's balance on an `investment` account valued by
balance, "Scalable Wealth: <its name>", with `origin { source: 'scalable',
externalId: <wealth portfolio id> }` -- found by origin, never adopted, its
balances read-only, one per day exactly as for the broker's cash. A
valuation `sc` reports as unavailable records nothing and is warned about:
unknown is not zero. The returns `sc` reports go in the run's report and are
not stored. An older `sc`, which does not list `wealth.overview` in `sc
capabilities`, gets a warning and the rest of the sync runs as before.

**A network failure is tried again** (ADR 0099). An `sc` exit of 30 -- the
network or the backend, and since v1.4.0 a session refresh that lost the
network and kept the session (`refresh_retryable`) -- reruns the whole read
twice, after 30 seconds and after two minutes, before the run fails. Only an
exit of 20 asks for a new login.

**ExternalOrigin** is on every synced record: `source`, `externalId`,
`syncedAt`, `sourceUpdatedAt`. `source` is a closed vocabulary, `ORIGIN_SOURCES` in
`personalos.config.js` -- `scalable`, `degiro`, `sheet` (the hand-kept
ledger, see Ledger), `statement` (a bank or card statement, see Statement),
`google-calendar`, and `demo` (the seed's sample rows, which are not
a source: see FinanceAccount) -- validated at the store boundary, so an
unknown source is refused. New synced records are stamped by `syncedOrigin()`. An origin may carry a
`detail`: what the source said that the record has no field for, flat text
under short keys, checked at the store (ADR 0041). The pair `(source, externalId)` is the
deduplication key. It is what makes an import idempotent, and what lets a live
source supersede a stale hand-entered row instead of sitting beside it and
double counting.

---

## Action

**Is** one named write the system makes on your behalf -- tick a habit,
declare time, add a journal entry -- with the params it takes, a **risk
class** and how it is undone (ADR 0037). A capture, an answer to a check-in
question and, later, Telegram and the skills all write through actions, so
one sentence may produce several. A capture's record is one `capture.*` action,
made under the origin `capture` with the capture's id, on the day it was
said; the capture itself and its memory entry are written outside the
registry, before and after it, since they are never undone. The registry is `lib/actions/registry.js`;
each action is a definition in `lib/actions/definitions/` that wraps a write
the store already has and adds no rule of its own.

An action is either **reversible**, and made at once, or a **proposal** you
accept (ADR 0080). Which requests are proposed is the caller's decision:
money the small model reads off a check-in note (`expense.record`) or off a
capture (`capture.expense` on the `model` route) is proposed, and so is money the
rules read when there is no account to file it on. Nothing else is. Money
with no account to land on is proposed all the same, and its row on Home
asks which one before it can be accepted (ADR 0100). A proposal is checked as if it would be made, then kept as an action
record `proposed` that has written nothing. **Accept** checks it again
against the store as it is now and makes it, and from then on it is a line
like any other that can be undone. **Discard** marks it `discarded` and
writes nothing. Undoing a note discards the proposals still waiting under
it. Home lists every proposal waiting under "To accept"
(`POST /api/actions/[id]/accept`, `/discard`). No action reaches outside the
system.

**Has** a `name`; a JSON Schema for its params, which is also what a model is
given as the tool's input schema; whether a model may ask for it at all
(`modelCallable`); and a `parse` that checks raw params with the domain's own
rules -- `isDayReading`, `isTimeArea` and `isTimeMinutes`,
`isHabitSkipReason` -- and returns the params that are run and kept. A rule
the store holds (which value a habit takes, a day in the future) stays in the
store: an action it refuses is filed as **failed** and writes nothing.

| Action | Params | Writes | Model may ask | Undo restores |
| --- | --- | --- | --- | --- |
| `habit.set` | `habitId`, `value` | the habit's value for the day; completing it clears the day's skip reason. Refused for a habit counted from a time area (ADR 0039) | yes | the value before -- **none at all** when there was none, which reads as not recorded, not as "not done" -- and the skip reason completing cleared |
| `habit.skip` | `habitId`, `reason` | the day's skip reason | yes | the reason before, or none |
| `mood.set` | `value`, 1 to 5 | the day's mood | **no**: given by tap, never read off the journal | the mood before, or unset |
| `energy.set` | `value`, 1 to 5 | the day's energy | **no** | the energy before, or unset |
| `time.set` | `area`, `minutes` | the area's minutes for the day, declaring the day | yes | the area's minutes before, and the day back to not declared if it was not and nothing else was declared since; a kept one on `study`, an area no more (ADR 0039), is locked |
| `time.none` | -- | the day declared as nothing, when it was not declared | yes | the day back to not declared, if it was not; a day already declared was left as it was |
| `journal.add` | `text`, `about` (an appointment's id, optional) | a journal entry on the day, word for word; with `about`, an `about` link from the entry to the appointment -- the check-in's note on how it went | yes | the entry deleted, its links with it |
| `appointment.none` | `appointmentId` | nothing but its record: the check-in's "nothing to note" about a past appointment, which answers its question | **no** | nothing to restore; the question is asked again |
| `capture.task`, `capture.goal`, `capture.appointment`, `capture.meal`, `capture.weight`, `capture.expense` | `captureId`, `fields` (what the classifier read, already checked) | a capture's record, by the store's own way of filing a capture -- the same as Refile -- with the `about` link from the capture and the person named; one per destination that files a record (`task` and `people` file a task). Refused, writing nothing, for an appointment with no day or time, a weight not read, money with no amount or no account to land on -- the last can still be proposed (ADR 0100) | **no** | the record deleted, its links with it |
| `task.create` | `title`, `band` (`week` unless given) | a plain task -- no person, no goal | yes | the task deleted |
| `expense.record` | `amount` in cents, `account`, `categoryId`, `note` | spending as a transaction, by a finance capture's rule (ADR 0026): on the account named when it is yours, else the default; with neither, refused. `note` is its description, and ends its receipt line | yes | the transaction deleted |

**Undo is refused once what the action wrote was touched since** -- your own
work on it outranks a correction from a receipt, as ADR 0013 rules for a
capture. For a task or a transaction that is an edit, a completion or the
record gone (`isCaptureRecordLocked`); for a journal entry, an edit or a
memory drawn from it, which deleting the entry would take with it (ADR 0027);
for a field of a day's log, the field no longer holding what the action set.
An action is undone once.

**What was drawn from a record is undone with it.** An action whose origin
is the record another action wrote -- the habit ticked and the money spent
read from the journal entry a check-in answer wrote -- stands on that record:
undoing the entry's line undoes them first, newest first, and is refused
while any of them cannot be undone, so nothing is left claiming an entry
that is gone. Each of them is still undone alone from its own line, and the
entry stays.

A list of actions is **not atomic**: each one is its own write (ADR 0011),
made in order, and one that fails never stops the others.

**Is kept** as an **action record**, in the store's `actions` (schema 22),
when it ran: its `name`, the parsed `params`, the `day` it acted on, its
`origin` -- `{ type, id }`, the type from `ACTION_ORIGINS` (`capture`,
`journal`, `checkin`) and the record it was made for or null (a check-in's
closed answer is made for none; what is read off its open answer, for the
journal entry the answer wrote) -- the entity
it wrote as `recordRef` (null for a field of a daily log), `before` (what undo
restores), `status` -- `done`, `failed` with its `error`, or `undone` -- and
`text`, the receipt line as shown. An action refused before it ran is not
kept. The record is a history of what was made; the record an action wrote
stays the only truth about a habit's value or a task's band.

### Receipt

**Is** what you are shown after the system filed something: one line per
action, in the order they were made, each one undoable while it can be. The
check-in ends with one receipt for all of it.

**Has** for each line the action's id (none for a request refused before it
ran), its name, its text, its status -- `done`, `undone`, `failed` or
`rejected` -- whether it can be undone now, and an error when there is one.
The text is a short sentence in English: "Move for 30 minutes ticked", "Read:
Forgotten", "Mood 4", "Work 1h 30m", "No time to declare", "Journal entry
added", "Task: Call the plumber", "Spent 18.40 on Groceries", and with a
note "Spent 18.00 on Eating out — lunch".

**Survives a refresh**: `receiptFor` rebuilds it from the kept records, by
day or by origin, so it shows what was made and what was undone since.
Rejected lines were never kept and are not on it. Undo is
`POST /api/actions/[id]/undo`.

---

## Home

**Is** the Today place (ADR 0037): the check-in, then what needs you, then
the commitments, then what is worth noting, then four tiles -- built around what needs a gesture,
not around cards to explore (ADR 0040). A section is there only when it has
something to say. Everything on it is derived on each load from what the
store holds (`lib/domain/derive/home.js`); nothing is stored for it, and
loading it calls no model and no integration (rule 3,
`tests/app/home-page-imports.test.js`). Today and the time are one instant
read in `USER_TIMEZONE` (`homeClock`, rule 4).

**Needs you** (`needsYou`), in this order, each only when present:

| Row | What | Opens |
| --- | --- | --- |
| an appointment | today's, not started yet (start time at or after now), earliest first; one a sync no longer sees (`confirmed: false`) is left out | nothing: no screen lists appointments |
| a task | overdue or due today (`dueToday`: the `today` band, overdue derived from `band` + `bandSetOn`), most urgent first, at most `limits.homeTaskCount`; overdue ones say by how many days, in the danger colour | the task's panel over Today (`/?task=`) |
| and N more | the tasks past the cap | Commitments, below (`/#commitments`), its Overdue and Today unfolded |
| captures not filed | how many of the captures the log shows (`limits.captureLogCount`) are still `unclassified` | the capture log |
| last week's review | while it is absent or unfinished (`lastWeekReview().pending`) | the Review screen on that week |

Yesterday's check-in is not repeated here: the check-in panel offers it.
With none of these, one line: "Nothing needs you right now."

**Commitments** (`commitments`, ADR 0074): every open task -- what the CRM
board held -- in four groups by `displayBand`: Overdue, Today, This week
(a task promised within six days among them), Later; an empty group is
left out, and with no open task the section is absent. Each group is a fold
with its count. Overdue and Today start folded, since Needs you lists them,
unless there are more than `limits.homeTaskCount` of them, when "and N
more" lands here and they start open; This week starts open, Later folded.
A row says how late the task is ("3d late", in the danger colour), else the
day it is promised for, else how many days it has waited; then its title
and who it is owed to (the `involves` link). It opens the task's panel, a
drawer over Today (`/?task=<id>`), whose group then starts open. The
panel edits the title, note, band, person and tags, completes, reopens and
deletes; the temperature is frozen (ADR 0037): kept, still ordering, not
edited. `/crm` redirects: `/crm?task=<id>` to that panel, anything else to
`/#commitments`.

**Worth noting** (`worthNoting`): at most `limits.homeNotesMax` sentences,
each a number and what it is compared with -- descriptive, no cause, no
verdict (ADR 0037) -- and each linking to the screen that shows it. Absent
when nothing differs. In this order:

| Note | Says it when | Links to |
| --- | --- | --- |
| this week's lever | last week's completed review set one | that review |
| a habit missed | a habit active today was not kept on its last `limits.homeMissedRunDays` scheduled days running before today, walking back at most four weeks: a kept day ends the run; a paused day, a day with nothing recorded, or the time not declared for a habit counted from it, is passed over (`missedRuns`) | Habits |
| habits kept | the habits kept so far this week (`keptSoFar`) and over the four whole weeks before (`keptBaseline`) differ by `limits.homeKeptRatePoints` whole percentage points or more, each resting on at least `limits.homeKeptRateMinDays` habit-days | Habits |
| spending | last week's spending (`weekFigures`, the month's rules) is `limits.homeSpendingRatio` or more off the weekly mean of the weeks before it, with at least `limits.homeSpendingMinWeeks` of them -- the week in progress is never compared with whole weeks | Finances |
| net worth | net worth moved over 30 days by `limits.homeNetWorthRatio` or more of its value then; nothing while it is unknown | Finances |

**The habits kept so far this week** sum every habit's `habitRate` from
Monday to yesterday, and today for a habit already answered -- kept, or given
a reason; a habit still open today is not a miss yet, so the figure does not
dip each morning. Null, shown as a dash, while nothing was due.

**The tiles** (`homeTiles`), one number and one label each, the whole tile a
link: Habits (the kept rate above; "No habits yet" with none active), Money
(net worth and its 30-day change; "No balance yet" while no account has a
value -- unknown, not zero), Goals (how many are open), Journal (entries
dated this week, else the last entry's day within a year). Under them, the
whole row wide, the money reading goes on (ADR 0048): **the net worth line**
over all tracked time, compact -- the same `worthChart` Finances draws --
with its change since the first month, the whole of it a link to Finances;
absent while there is no net worth to draw.

**Is not** where anything is ticked, edited or explored: the habits are
ticked by the check-in and on the Habits screen, and every other block reads
what those wrote. A check-in answer refreshes the route, so the sections and
tiles follow it.

---

## Check-in

**Is** the one conversation a day in which the system asks and you answer:
a few questions, under three minutes, on the dashboard or from a channel
(ADR 0037). There is one per day and it can be answered in pieces. It is not
stored: the questions are derived from the day's data, and the answers are
actions, kept as action records under the origin `checkin`, so the day's
check-in receipt is `receiptFor({ day, origin: { type: 'checkin' } })`.

**Is not** a form with a confirmation at each step. The answers are filed at
once, and an answer is corrected by answering again: the same closed answer,
filed over what the day holds. Undoing a line still opens its question again,
and is how what was filed from a note is taken back.

**Is done** when every question but the open one is answered
(`isCheckinDone`). Nothing marks it done; it is read off the data. A day is
**filled** when it is done, **not filled** when no question but the open one
is answered, and **partly filled** in between (`checkinFill`); a habit given
a skip reason, paused included, is answered. A habit counted from a time area
is never a question, so it never adds to what is left (ADR 0039).

**The week** is the seven days ending today, in the user's timezone, each
filled, partly filled or not (`checkinWeek`, `lib/domain/derive/checkin.js`),
computed from the same questions each day would ask -- derived on every
read, never stored (rule 6). Any of the seven can be filled and changed;
never a future day.

`GET /api/checkin?day=` asks a day -- today unless one is named, never a
future one -- and answers the questions, `done`, `counted` (the habits
scheduled that day and counted from a time area, `countedHabits`: id, label,
area), `answers` (the day's mood,
energy, time, habit values and skip reasons), `notes` (each open answer kept,
in its words, with the lines of what was filed from it), the day's receipt
and `week`. `POST /api/checkin` takes `{ day?, answers: [{ questionId, value
}] }`, files them and answers the same, recomputed, with `receipt` -- the
lines of that request alone, rejected ones included -- and `dayReceipt`, the
day's whole check-in receipt. GET calls no model, and neither does a closed
answer; an open answer is read by the small model, after its journal entry
is kept (see Check-in question).

**Lives** at the top of Home, as the check-in panel (`components/CheckinPanel.js`),
where the Close the day card was -- that card is gone, and its mood, energy,
time, open habits and journal line are the check-in's questions now. The
panel reads the day as GET does, through `lib/checkin/day.js`, so loading
Home calls no model and no integration (rule 3). The day it shows is in the
address, `?checkin=YYYY-MM-DD`, one of the week's seven days; anything else
is today.

At the top, the week as a strip of seven days, each marked filled, partly
filled or not, the day shown chosen; the day's headline -- "Today · 4 left",
"Friday · 1 left", "Yesterday is filled" -- and a bar with one segment per
question the day needs (`isRequired`). While today is shown and yesterday is not filled, a quiet banner
offers it ("Yesterday isn't filled yet -- Fill it"); older open days are left
to the strip, and so is yesterday after two days running with nothing said
(ADR 0104).

Then **one question at a time**: the first one left, in a card -- a check
habit's one Yes and its skip reasons as the "no, because"; a counter's
stepper and Save, then the reasons -- the count goes past its target and
is kept as said, and a counter whose target is at least the first of
`COUNTER_BLOCKS` (15) adds +15, +30, +45 or +60 in one press, minutes said
in quarters of an hour; five taps for mood and for energy; the
time stepped per area in half hours and saved as one answer, or "Nothing to
declare"; a past appointment's time, a line on how it went and Save, or
"Nothing to note" -- an area some habit is counted from says so under its name
("Counts as Gym"). Each answer is POSTed as it is given, the panel is redrawn from
what the server answers, never from what it sent, and the card moves on;
then the rest of Home is re-read, so its sections and tiles follow. Back goes to
the question before, answered or not; "Skip for now" sets one aside until
the others are asked. The open question and energy never count as left.

Once the day is filled, **its summary** replaces the card: mood, energy,
habits kept out of those scheduled and not paused, the time declared with a
bar by area (`checkinSummary`), each habit kept or why not, and the notes. A
habit counted from a time area is listed with the others, kept or missed by
the time, its line saying where from ("From Training 1h", "No Training
time"); in the sheet it has that hint in place of Yes, and its reasons.
Under a note, what the small model filed from it is listed with an Undo per
line, since nothing else shows it; then the box for another note
("Anything worth noting?", optional, emptied once kept). **Edit answers**
opens the sheet of every answer of the day -- also offered while a day is
being filled -- where each is changed in place by answering again, a note can
be removed with what was filed from it, and another added.

### Check-in question

**Is** something the day's data does not yet say, computed from the data by
`checkinQuestions` (`lib/domain/derive/checkin.js`), never by a model, in
this order:

| Question | `id` | Asked when | Answered when |
| --- | --- | --- | --- |
| a habit | `habit:<habitId>` | the habit is scheduled that day -- a day off, a habit not active, or one counted from a time area (the time answers it, ADR 0039) is not asked | complete (a check ticked, a counter at that day's target) or given a skip reason (`openHabits`) |
| a past appointment | `appointment:<appointmentId>` | an appointment of that day still in its calendar has started -- every one on a day gone by, those whose start is not after now today -- in the order of its start (`pastAppointments`): "How did *it* go?" | the day's check-in kept a note about it or said there was nothing to note, and that line is not undone |
| mood | `mood` | always | the day has a mood |
| energy, optional | `energy` | always | the day has an energy; the day is filled without it (ADR 0104) |
| time | `time` | there is an area in `TIME_AREAS` | the day is declared, nothing included (`time !== null`) |
| the open question | `open` | always, last: "Anything worth noting today?" | never: it can be answered more than once |

A question the day already answers is still listed, marked answered, so a
screen can show it done; what is left to ask is `openQuestions` -- the
unanswered ones and the open one. A habit question also says what it takes:
`habitType`, and a counter's target that day; an appointment question its
`startTime`. Whether an appointment was answered is read off the day's
check-in records, not its links, so undoing the answer asks it again.

**Is answered** by a closed answer, turned into actions by rules
(`lib/checkin/closed.js`), never by a model: a habit takes `{ done: true }`
(`habit.set`, a counter filled to that day's target), a counter `{ value: n }`,
any habit `{ skip: reason }` (`habit.skip`; on a check ticked that day,
`habit.set` `false` first, since a reason is never kept beside a habit kept --
a counter at its target is lowered by a `{ value }` first); mood and energy `{ value }`;
time `{ areas: { <area>: minutes } }` (a `time.set` per area) or
`{ none: true }` (`time.none`); a past appointment `{ text }` -- a journal
entry, word for word, with an `about` link to the appointment (`journal.add`
with `about`) -- or `{ none: true }` (`appointment.none`, which writes nothing
but its record); the open question `{ text }`. A habit counted
from a time area is not a question but is answered by its `habit:<habitId>`
with `{ skip: reason }` only (`actionsForCounted`); `{ done }` is refused with
the sentence that says its day is the time's. The values are
the actions' to check; an answer to a question the day does not ask, a value
of the wrong shape and a value its action refuses are each a rejected line,
and the other answers are filed all the same.

**The open answer is a journal entry first**, word for word (`journal.add`),
kept before anything reads it (rule 2). Then the small model reads it for
the records it names (`lib/checkin/interpret.js`, ADR 0037's second tier):
"ho fatto palestra e speso 18 euro di pranzo" proposes the expense, and the
gym's time when the sentence says how long -- the gym being counted from
Training -- or ticks a habit ticked by hand. The model is offered every action a model may ask for but
`journal.add` -- the entry is never filed twice -- and is told the day, the
habits the day still holds nothing for (by id), the habits counted from a
time area (by name and area, never as habits to tick), whether the day's
time is already declared, your expense categories (by id) and the names of the
accounts money is spent from. The day is read again after the entry is kept,
so the closed answers given before it, in the same request too, count: a
request for a habit that already has a value or a skip reason, for a habit
counted from a time area, or for time on a day already declared, is dropped -- "went to the gym" after "Gym: done"
does not tick the gym twice. What it asks for is filed through
the registry like any request: an unknown habit, an amount that is not whole
cents, a category that is not yours is a rejected line, and the rest are
filed. Each action is made under the origin `checkin` with the entry as its
id, so it is on the same receipt as the entry and is undone with it; each
record one writes -- a task, a transaction -- gets a `derived_from` link to
the entry (rule 7). A sentence with nothing to file files nothing more. With
no key nothing is called. An expense read off it is proposed, not spent
(ADR 0080): it waits under the note with Accept and Discard. A model that errors, times out, is cut off at its
ceiling or answers junk files nothing more either -- the entry is kept and
the answer succeeds. Mood and energy are never read off it. A note about a
past appointment is a journal entry too, and is read the same way: "dentista,
pagato 80" proposes the expense.

---

## Schedule

**Is** one thing the system does on its own clock, declared in
`personalos.config.js` (`SCHEDULES`) and nowhere else: an `id`, a `time` of
day (HH:MM, read in `USER_TIMEZONE`), the ISO `days` it applies to (1 Monday
to 7 Sunday), an `engine` (`script` or `small-model`; never the strong model),
a `catchUp` rule, and optionally what it `needs` of the machine. A schedule is configuration, not data: nothing about it
is stored, and neither is its next run.

- **Slot**: one moment it is meant to run -- its time on an allowed day.
- **Due** is derived (`lib/domain/derive/schedule.js`): the latest slot that
  has passed is later than the start of the schedule's last run, of any
  outcome and whoever started it. A schedule never run is owed its latest
  slot.
- **Catch-up**: `once` runs a missed slot late, however late, one time -- a
  sleep across several slots owes one run; `same-day` runs it late only while
  the slot's day is still today and drops it otherwise.
- **One run at a time**: a schedule with a run in flight starts nothing.
- **Needs** (ADR 0066): one of `SCHEDULE_NEEDS` in `personalos.config.js`, so
  far only `unlocked`, the Mac's screen not locked. A due schedule whose need
  is not met **waits**: nothing runs and no run is recorded, the slot stays
  owed, and it runs at the first tick that finds the machine ready
  (`isMachineReady`, `lib/scheduler/machine.js`). A need that cannot be read
  counts as met. A run started by hand does not ask.
- **A failed run is not run again** for its slot. A job may try again inside
  its run when the network was not there (ADR 0102, `lib/retry.js`): the
  reminder, the calendar and the broker, after 30 seconds and two minutes.
- It runs only in the process `npm run serve` started (ADR 0062).

Schedules so far, in `USER_TIMEZONE`:

- `nightly-backup`, 03:00 every day, copies the data to the backup folder;
- `prune-runs`, 03:30 every day, removes runs older than 90 days;
- `sync-calendar`, 07:00 every day, reads the calendar feed;
- `sync-scalable`, 07:00 on Monday, syncs the broker; needs `unlocked`, as
  the broker's signing key cannot be used while the Mac is locked;
- `evening-reminder`, 21:30 every day, `same-day`: one Telegram message
  when a closed question of today's check-in is unanswered (ADR 0068).

## Run

**Is** the record of one execution of a schedule (ADR 0063), kept in `runs`
and written once, when the run ends: `schedule` (one of `RUN_SUBJECTS`: a
declared schedule's id, or a channel's for what a channel does on its own,
ADR 0064),
`startedBy` (`schedule`, `user`, `telegram`), `engine`, `startedAt`,
`durationMs`, `outcome` (`ok`, `failed`, `skipped`), `reason`, `wrote`, and
for a model run `model`, `inputTokens` and `outputTokens`.

- `reason` is the error of a failed run and why a skipped run did not work
  ("nothing configured"), so a skipped run is not mistaken for one that never
  tried. A job may report an expected failure with a short code such as
  `needs-login` (`RUN_REASONS`).
- `about` and `messageId` are kept only by a run that sent a message (the
  evening reminder, ADR 0068), or by the one a tap records, `startedBy`
  `telegram`, when the send heard no answer (ADR 0105): the day it was about, and the channel's id of
  the message, so a reply to it is recognised. Absent on every other run.
- `wrote` is counts by kind (`RUN_WRITE_KINDS`), what the run changed: a sync
  that found nothing and one that changed the data read differently.
- **Cost in money is never stored**: it is derived from the tokens and
  `MODEL_PRICES` in `personalos.config.js` (`runCostMicros`); a model with no
  price is shown with no cost, never at zero. The page that lists runs is
  the Jarvis place, `/jarvis` (ADR 0079; `/manage/runs` redirects).
- Kept 90 days (`limits.runRetentionDays`); the nightly schedule removes older
  runs. A job that throws is recorded `failed` with its message.
- The last run of a schedule is the input of "is it due". `SyncState` is not
  folded into runs: the manual scripts still write it.

## Channel

**Is** a way a sentence of mine reaches the system from outside a page, and
the only kind of code that may send one out (ADR 0064). A closed list,
`CHANNEL_IDS` in `personalos.config.js`; one so far, `telegram`.

**Is not** an integration: an integration is a source the system reads on
its clock and never writes to (ADR 0010). And not a schedule: a channel has
no time of day and is never due.

- **One chat.** The Telegram channel listens to the chat in
  `TELEGRAM_CHAT_ID` and to no other. An update from anywhere else is
  dropped as soon as its chat is read: no reply, nothing kept of it.
- **Text, voice notes, taps and the check-in form.** Anything else gets one fixed line pointing to the Shortcut.
- **Update id**: Telegram's id of an update, and the key of the message it
  carries. An update is handled first and acknowledged after, so one may
  arrive twice; what is filed from it is filed once per update id.
- **Off**: with the token or the chat id missing the channel does not start
  and asks nothing of Telegram. That is recorded as one `skipped` run under
  the channel's id, reason `not-configured`.
- **What it says on its own** is fixed text (`lib/telegram/texts.js`), with
  no slot for data: the reminder and the failure alerts. Only a reply to
  what I just sent may be built from data.
- **The evening reminder** (ADR 0068) is the one message the system starts:
  that the check-in is open, and the app's address when
  `PERSONALOS_BASE_URL` is set. Never a second one for a day once Telegram
  confirmed the first or I tapped it (ADR 0105).
- **The check-in by tapping** (ADR 0103): the reminder's buttons take the
  closed questions one step at a time in that same message. Habits and
  appointments are named only after a tap. A counter's tap is its target,
  one reason goes to every habit left, and a button carries its day, so last
  night's message answers last night.
- **The check-in form** (ADR 0111): with `TELEGRAM_FORM_URL` set, a button
  fixed under the chat opens the whole check-in on one screen, sent once and
  filed when the Mac wakes; the reminder brings it in place of its own two.
  It says its own day, what is left empty changes nothing, and a habit
  unticked never undoes one ticked elsewhere. `/checkin` brings the button.
- **A reply to a reminder** is the open answer of the day that reminder was
  about, even after midnight: a journal entry on that day first, then read
  by the small model, once per update id.
- **Any other text** (ADR 0069) is a **question** when it ends with a
  question mark, and a **capture** otherwise. A capture goes through the
  capture bar's entry point (`fileCapture`) with origin `telegram`, once per
  update id, and the reply names its destination and nothing else. A
  question is answered as the bar's Ask mode answers and stored nowhere; its
  reply is the answer and may carry data. It is asked to be brief (ADR 0071):
  one statement is a sentence, several are points, no point repeats another,
  and the notes about the answer follow a blank line. What was read is said
  only under "not in your data" (ADR 0072).
- **It speaks Italian** (ADR 0072): every fixed sentence, a capture's reply
  and the line about what was read. The app's screens stay in English.
- **A failure alert** (ADR 0069) is one fixed sentence, the schedule's own,
  sent when a schedule's run failed and the run before it had not; a
  skipped run is read past. Nothing more until it succeeds. A broker sync
  that failed with `needs-login` has its own sentence. Derived from the run
  log (`failureAlert`), never stored; with the channel off nothing is sent.
- It listens only in the process `npm run serve` started, like the scheduler.

## Jarvis (planned)

**The place** exists in a first step (ADR 0079): `/jarvis`, in the nav,
holds the run log. Questions are asked from the bar on every page; their
answers are not kept yet, by choice. The rest of this section is planned.

Every term in this section is **planned, not built** (ADR 0037). The words
are fixed here so the code that follows uses them; nothing below is stored or
derived yet. Mood and energy, and time against areas, decided with them,
are built: see Daily Log. So are the skip reason and a habit's rate: see
Habit. So are the action and the receipt: see Action, and the check-in and
its questions: see Check-in.

### Skill

**Is** one thing the system knows how to do, by name: run the check-in,
import a statement, read the week. It may be started by you, by a schedule or
by another skill, and it says which engine runs it. A skill that needs the
strong model starts only on your command.

A **run** of a skill is built as the run of a schedule: see Run.

### Coach

**Is** the stance the system takes when it speaks about you: it pushes on
commitments you made, cites your data for every push, and proposes rather
than reproaches. It compares descriptively, always with the number of days,
and never says one thing causes another outside an experiment.

**Is not** therapy, and not a source of advice with no record behind it.

### Observation

**Is** a statement the coach wrote about a period, citing the records and
figures it rests on. It is **proposed**, then **kept** or **discarded** by
you; a discarded one does not come back. It is the one text a model writes
that is kept, and only after you keep it.

**Is not** a memory: a memory is a fact about you, an observation is a
reading of a period.

*Built as* an **insight** (ADR 0091; the entity `observation` is a
balance's, under Finance). The coach writes a **weekly reading** only when
you press the Review screen's button, on the strong model
(`ANTHROPIC_MODEL_COACH`, Sonnet 5.5): it is given the week's figures from
the screen's own `weekFigures`, each with the days it covers, the week
before's, the if-then commitments due and the experiments that touch the
week -- never the journal -- and answers up to `limits.coachItemsMax` items,
each an `observation`, a `push` (on a commitment) or a `proposal`
(`INSIGHT_KINDS`), each citing what it rests on. An item that cites nothing
it was given, or breaks one of the coach's rules (`lib/coach/rules.js`: a
number from nowhere, a comparison without its days, a cause without an
experiment, a reproach, a push on no commitment), is dropped and counted.
Nothing is stored but the run (`weekly-reading`, engine `strong-model`).

An item you **keep** or **discard** is an insight: `week` (its Monday),
`kind`, `text`, `cites` (the refs it rests on: a figure's, a commitment's,
an experiment's), `status` (`INSIGHT_STATUSES`). The same words for the same
week are one insight, whose status the latest choice sets. A kept one stays
under its week on the Review screen and can be forgotten (deleted); a
discarded one is never shown, and both are sent with the next reading of
that week so neither is said again.

### Commitment

**Is** a promise in the form "if this happens, then I do that", made by you,
usually on a goal. It is shown again when what it protects slips, because a
plan never shown again does nothing.

**Is not** a task: nothing completes it.

Not the Commitments section on Today (ADR 0074): that lists open tasks,
in the sense the Task entry uses the word. On screen it is called an
**if–then**, so the two never share one (ADR 0090).

**Has** `when` (the "if"), `action` (the "then"), `droppedOn`, and the usual
`id`, `createdAt`, `updatedAt`. The goal it protects is a `protects` link
(rule 5), made in the same write as the commitment and never by hand; the
goal must exist and be open. Deleting the goal deletes its commitments.

**It comes back** when its goal slips -- in a period past the one its
horizon set (`slippedPeriod`), or past its target date -- while the goal is
open and the commitment not dropped (`commitmentsDue` in
`lib/domain/derive/commitments.js`, derived, never stored). Home's "Worth
noting" says it after the lever: "Ship the course slipped (2nd week). You
said: if …, then …", linking to the goal.

**Dropped** when it no longer holds: `droppedOn` is set once, it stays
listed on its goal, faded, and never comes back; it is no longer corrected.
Made, listed, dropped and deleted in the Goals panel, under the goal's
fields.

### Experiment

**Is** a change you declare for a fixed stretch -- "this, for two weeks" --
so that the days inside it can be compared with the days outside. A review
closes it. It is the only ground on which the system says a change did
something (ADR 0089).

**Has** `change` (what you do differently, one line), `measure` (what you
will look at to tell, one line, possibly empty), `from` and `to` (its first
and last day, both counted), `closedOn`, `verdict` and `note` (what the
review made of it), and the usual `id`, `createdAt`, `updatedAt`.

**Declared before it runs**: `from` is today or later, at most
`limits.experimentStartWithinDays` ahead, and the stretch is
`limits.experimentMinDays` to `limits.experimentMaxDays` days. A stretch
named after it began could be called an experiment once it looked good.
**One at a time**: no day is shared with another experiment -- a closed one
by the days it ran -- because two together could not say which change did
what. While open, the change and the measure may be corrected, the last day
moved (never before today) and the first day moved until it starts.

**Where it stands is derived** (`lib/domain/derive/experiments.js`), never
stored: `planned` before `from`, `running` through `to`, `due` once its days
are over and no review has closed it, `closed` once one has.

**Closing** is the review's: a `verdict` from `EXPERIMENT_VERDICTS` --
`keep`, `drop`, `unclear` -- and an optional `note`, on a day it has
started; `closedOn` is that day, and `experiment.closed` is written once,
with the verdict. Closed before `to`, it **ended early**: its days end on
`closedOn`. Once closed, its change and days are history and only the
verdict and note are corrected. One that has not started is deleted, not
closed. **Deleting** removes it; its events stay.

*Where it is shown*: the Review screen, under the week -- every open one,
and each closed one that ran in the week or was closed in it or the week
after, when the week is usually reviewed -- with Close,
Delete, and the form to declare the next while none is open.

**A challenge** is an experiment measured by habits (ADR 0098): "these five
habits, every day, for thirty days". The habits are chosen when it is
declared -- existing ones, kept on its first day, at most
`limits.experimentHabitsMax` -- and linked `measured_by`, experiment →
habit, in the same write; a link made by hand is refused, and deleting the
experiment removes them. The habits stay ordinary habits: ticked in the
check-in, on the Habits screen, counted in every habit figure. What the
challenge adds is a reading over its own days (`challengeReading`), never
stored: a day is **full** when every habit of it scheduled that day was kept
against that day's target, a paused habit leaving the day as it leaves a
habit's rate; the **run** is the full days in a row up to today, today
counted once full and never held against while it is going; each habit
reads its days kept of its days scheduled (`habitRate`). *Where it is
shown*: Today, under the check-in, while it runs or waits for its review --
its day, its full days, one cell per day and each habit with today -- and
the Review screen names its habits under it, with what its days say
(`challengeSummary`), before the verdict: each habit's days kept of its days
scheduled, its missed days by reason with the days nothing was recorded
apart, and mood and energy over its days beside the
`CHALLENGE_BEFORE_DAYS` days before it, each with the days it rests on. Two
stretches side by side, never a cause: the verdict is the review's. Keeping,
changing or archiving a habit afterwards is done in the habits list below.

### Wellbeing check

**Is** the monthly wellbeing scale (ADR 0037, ADR 0092): the WHO-5
Well-Being Index, five statements about the last two weeks, each answered
from "At no time" (0) to "All of the time" (5), once a month. Its wording
and answers are `WELLBEING_SCALE` in `personalos.config.js`, as the WHO
publishes them: a validated scale is never reworded.

**Has** `month` (YYYY-MM), `answers` (five whole numbers, 0 to 5, in the
scale's order), and the usual `id`, `createdAt`, `updatedAt`. One per month:
answering again corrects it. A month that has not started is refused.

**The score is derived** (`lib/domain/derive/wellbeing.js`): the raw sum
times 4, 0 to 100, as the WHO scores it. It is shown as it is, never
coloured: a low score is not an alarm the system raises.

*Where it is asked*: the Review screen, under the experiments -- the five
statements while this month has no answers, the score and the last answered
month's once it has, with Change.

### Reading session

**Is** one stretch of reading on the e-reader, as Almanac recorded it (ADR
0110). **Has** `startedAt`, `seconds`, `book` (the source's name for it,
often a file name) and `origin`, all the source's.

**Derived** (`lib/domain/derive/reading.js`): a day's minutes. A session
counts for the day it started. A day with no session is unknown, not zero.

*How it arrives*: the sessions file Almanac's settings download, given to the
Reading card on the Jarvis screen. The same file twice changes nothing.

*Where it shows*: one line in the check-in, "Read on your e-reader: 25m".
It is a reminder: it answers no question and ticks no habit.

---

## Canonical vs derived — the register

| Canonical | Derived (never stored) |
| --- | --- |
| profile, habit definitions (including periods, and the time area a check is counted from) | overdue, days overdue, a task's age, board column and By person group |
| finance categories (two levels, kind on the top level, fixedCost, archived) | whether a habit is active/archived on a day; a subcategory's kind; the day of a habit counted from a time area (`habitValueOn`) |
| task title, note, band, bandSetOn, temperature, tags, position, completedAt | habit streak, completion ratio, per-habit rates (a habit's rate over a span: kept of scheduled, paused days, misses by reason), history heatmap cells, the thirty-day summary |
| people | health averages, day totals |
| goals, including horizonSetOn | goal progress when metric-backed, slipped and its period, a passed target date |
| reviews (answers, lever, completedAt) | a review's week figures: habits, intake, spending, what was closed |
| experiments (change, measure, from, to, closedOn, verdict, note) | whether an experiment is planned, running, due or closed; which of its days today is; the days it ran |
| if-then commitments (when, action, droppedOn) | whether a commitment is due: its goal open and slipped |
| insights: the weekly reading's items you kept or discarded (week, kind, text, cites, status) | the reading's figures, from `weekFigures` |
| wellbeing checks (month, five answers) | the WHO-5 score out of 100 |
| reading sessions (start, seconds, book) | the minutes read on a day |
| action records (name, params, day, origin, recordRef, before, status, error, the receipt line's text) | whether a receipt line can be undone now |
| journal entries | the month's flows (income, spending, what is left, per category with share and change), the savings rate, fixed vs variable, what was invested (from the trades) and kept, a line's average month in a year -- transfers and not-counted transactions excluded, a paired refund in its purchase's category; whether a transaction is a transfer; what is left of a purchase after its refunds; whether a movement is interest and an account's month of it as one row |
| memory entries | current net worth, an account's value between balances, a holding's units held and value, its cost basis, profit or loss, realised, change since the last price day and year to date, the monthly history and the 30-day and 1-year changes |
| captures | days until deadline |
| links, events | |
| daily logs (ticks, skip reasons, meals, measurements, the day's mood and energy, the day's time declared against areas) | the average mood and energy over a week or 30 days, and how many days each rests on; a day's total time and the time by area over a span, over the declared days |
| finance accounts (including valuation and archivedOn), observations, trades, prices, transactions (signed amount, counter account, notCounted, tags) | |
| runs (schedule, starter, engine, start, duration, outcome, reason, counts written, model and tokens) | whether a schedule is due and when it is next due; the cost of a model run (ADR 0063) |
| **net worth snapshots** — the one exception, not written in one currency (ADR 0022) | |

---

## Open questions

Recorded rather than answered, so nobody silently invents an answer:

1. **Answered (ADR 0021):** a capture filed as `goals` gets the horizon
   `week`, changed on the Goals screen; the classifier does not read one.
2. **Answered (ADR 0020):** a capture filed as `health` lands in a weight
   when it names one; weight is the first, and so far only, metric.
3. **Answered (ADR 0018):** a capture never creates a Person; it only links
   an existing one. Creating silently risked duplicates from spelling.
4. **Answered (ADR 0026):** a capture filed as `finance` files a Transaction
   when it names an amount and there is an account to file it on -- the one
   it names, or the default account; with an amount and no account it waits
   as a proposal that asks for one (ADR 0100); with no amount it stays a
   capture and a memory entry.
