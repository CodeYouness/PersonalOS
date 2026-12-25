/**
 * The vocabulary of PersonalOS, in machine-readable form.
 *
 * This file has no runtime behaviour on purpose: it is the type-level twin of
 * docs/domain.md. When a concept changes, both change in the same commit.
 *
 * Two rules govern everything below and are worth reading before the types:
 *
 * 1. CANONICAL vs DERIVED. A field is canonical when you decided it or a
 *    source observed it. Anything computable from canonical data is derived
 *    and is NOT stored -- it is computed in lib/domain/derive/. The one
 *    documented exception is the net worth snapshot, which is a history that
 *    cannot be recomputed. See ADR 0008.
 *
 * 2. RELATIONS LIVE IN LINKS. No entity holds a foreign key to another. A
 *    task does not carry a personId; there is a Link saying
 *    task --involves--> person. One place to look, one place to query. See
 *    ADR 0006.
 */

/**
 * Fields every canonical entity carries. Not a base class -- JSDoc has no
 * useful inheritance here -- but the same four fields, spelled the same way,
 * on everything.
 *
 * `source` answers "who created this", which is the first question you ask
 * when a record looks wrong.
 *
 * @typedef {object} Envelope
 * @property {string} id prefixed reference, e.g. "task_9f2c"
 * @property {string} createdAt ISO instant
 * @property {string} updatedAt ISO instant
 * @property {'user'|'capture'|'journal'|'checkin'|'integration'|'derived'|'seed'} source
 *   `checkin` is an answer given in the check-in (ADR 0037)
 */

/**
 * Provenance for anything that came from outside PersonalOS.
 *
 * The pair (source, externalId) is the deduplication key: it is what lets an
 * import run twice without doubling your net worth, and what lets a live
 * source supersede a stale row rather than sit beside it.
 *
 * @typedef {object} ExternalOrigin
 * @property {string} source the integration name, e.g. "scalable", "xlsx"
 * @property {string} externalId stable id in that system
 * @property {string} syncedAt ISO instant of the sync that wrote this
 * @property {string | null} sourceUpdatedAt when the source last changed it
 * @property {Record<string, string> | null} [detail] what the source said
 *   about the record that it has no field for -- a statement's own category,
 *   merchant, counterparty, movement type (ADR 0041). Flat text, the
 *   source's: a re-import rewrites it with the rest of the origin. Absent on
 *   records written before it existed, and on sources that say nothing more.
 */

/**
 * An edge in the life graph.
 *
 * Links are their own collection rather than fields on entities, so that
 * relating two things never requires a write to either of them -- which
 * matters when the AI proposes a link with a confidence, or when the two ends
 * are owned by different parts of the system.
 *
 * `rel` comes from LINK_RELS. The vocabulary is closed: an open one becomes
 * unqueryable within a year because nobody remembers the spelling.
 *
 * @typedef {object} Link
 * @property {string} id
 * @property {string} from reference
 * @property {string} to reference
 * @property {string} rel one of LINK_RELS
 * @property {number | null} confidence 0..1 when a model proposed it, else null
 * @property {string} createdAt ISO instant
 * @property {'user'|'capture'|'journal'|'checkin'|'integration'|'derived'|'seed'} source
 */

/**
 * Something that happened, at a time.
 *
 * Append-only, and never the truth about state: an event points at the
 * canonical entity through `subject`. `payload` exists only for things that
 * have no entity of their own -- a failed sync, for instance.
 *
 * @typedef {object} Event
 * @property {string} id
 * @property {string} type one of EVENT_TYPES
 * @property {string} at ISO instant
 * @property {string} date day key, in the user's timezone, for timeline queries
 * @property {string | null} subject reference to the entity it concerns
 * @property {Record<string, unknown>} payload only what no entity holds
 * @property {'user'|'capture'|'journal'|'checkin'|'integration'|'derived'|'seed'} source
 */

/**
 * A weekly review: what you wrote about a week, and nothing else (ADR 0034).
 * The week's figures are derived when it is read, never stored here.
 *
 * @typedef {object} Review
 * @property {string} id
 * @property {string} period one of REVIEW_PERIODS
 * @property {string} from day key of the period's first day (a Monday for `week`)
 * @property {{ worked: string, heldBack: string, change: string }} answers each possibly empty
 * @property {string} lever one sentence for next week, possibly empty
 * @property {string | null} completedAt ISO instant, set once; there is no reopen
 * @property {string} createdAt
 * @property {string} updatedAt
 * @property {'user'|'capture'|'journal'|'checkin'|'integration'|'derived'|'seed'} source
 */

/**
 * A change you declare for a fixed stretch -- "this, for two weeks" -- so the
 * days inside it can be compared with the days outside (ADR 0089). It is the
 * only ground on which the coach says a change did something. A review closes
 * it with a verdict; whether it is planned, running or waiting for that review
 * is derived (lib/domain/derive/experiments.js), never stored.
 *
 * @typedef {object} Experiment
 * @property {string} id
 * @property {string} change what you do differently, one line
 * @property {string} measure what you will look at to tell, one line, possibly empty
 * @property {string} from day key of the first day
 * @property {string} to day key of the last day planned, counted
 * @property {string | null} closedOn day key the review closed it; before `to`, it ended early
 * @property {string | null} verdict one of EXPERIMENT_VERDICTS once closed, else null
 * @property {string} note what the review said about it, possibly empty
 * @property {string} createdAt
 * @property {string} updatedAt
 * @property {'user'|'capture'|'journal'|'checkin'|'integration'|'derived'|'seed'} source
 */

/**
 * A promise in the form "if this happens, then I do that", made on a goal
 * (ADR 0090). The goal it protects is a `protects` link, never a field
 * (rule 5). Nothing completes it; it is dropped when it no longer holds.
 * Whether it is due -- its goal slipped -- is derived
 * (lib/domain/derive/commitments.js).
 *
 * @typedef {object} Commitment
 * @property {string} id
 * @property {string} when the "if": what happens
 * @property {string} action the "then": what you do
 * @property {string | null} droppedOn day key it was dropped, else null
 * @property {string} createdAt
 * @property {string} updatedAt
 * @property {'user'|'capture'|'journal'|'checkin'|'integration'|'derived'|'seed'} source
 */

/**
 * One item of the coach's weekly reading that you kept or discarded (ADR
 * 0091; docs/domain.md, "Observation"). A kept one is the one text a model
 * wrote that is kept; a discarded one is kept only so it is not said again,
 * and is never shown.
 *
 * @typedef {object} Insight
 * @property {string} id
 * @property {string} week day key of the Monday of the week it reads
 * @property {'observation' | 'push' | 'proposal'} kind one of INSIGHT_KINDS
 * @property {string} text as the model wrote it
 * @property {string[]} cites the refs it rests on, as the reading was given them
 * @property {'kept' | 'discarded'} status one of INSIGHT_STATUSES
 * @property {string} createdAt
 * @property {string} updatedAt
 * @property {'user'|'capture'|'journal'|'checkin'|'integration'|'derived'|'seed'} source
 */

/**
 * The monthly wellbeing scale for one month (ADR 0092): the five WHO-5
 * answers, each 0 to 5, in the order of WELLBEING_SCALE.items. The score is
 * derived (lib/domain/derive/wellbeing.js), never stored.
 *
 * @typedef {object} WellbeingCheck
 * @property {string} id
 * @property {string} month YYYY-MM
 * @property {number[]} answers five whole numbers, 0 to 5
 * @property {string} createdAt
 * @property {string} updatedAt
 * @property {'user'|'capture'|'journal'|'checkin'|'integration'|'derived'|'seed'} source
 */

/**
 * A voice note kept as it was recorded (ADR 0093): the audio is a file
 * under `<DATA_DIR>/voice/`, this is what is known about it. The capture it
 * was transcribed into links to it, `derived_from`; its words are that
 * capture's text, never stored twice.
 *
 * @typedef {object} VoiceNote
 * @property {string} id
 * @property {string} file the audio, relative to `<DATA_DIR>/voice/`: `YYYY/YYYY-MM-DD/<name>.<ext>`
 * @property {string} mediaType one of the keys of VOICE_AUDIO_TYPES
 * @property {string} origin the surface it came through, one of CAPTURE_ORIGINS
 * @property {string | null} clientId the surface's own id for it (ADR 0033), null when it sent none
 * @property {string} saidAt when it was recorded
 * @property {string | null} filedAt when it was transcribed and filed; null while it waits
 * @property {string | null} failure why the last try did not file it, null when none failed
 * @property {string} createdAt
 * @property {string} updatedAt
 * @property {'user'|'capture'|'journal'|'checkin'|'integration'|'derived'|'seed'} source
 */

/**
 * One stretch of reading on the e-reader, as a source recorded it (ADR
 * 0105). Every field is the source's; the day it counts for and a day's
 * minutes are derived (lib/domain/derive/reading.js).
 *
 * @typedef {object} ReadingSession
 * @property {string} id
 * @property {string} startedAt ISO instant
 * @property {number} seconds how long, a positive whole number
 * @property {string} book as the source names it, a file name included
 * @property {ExternalOrigin} origin
 * @property {string} createdAt
 * @property {string} updatedAt
 * @property {'user'|'capture'|'journal'|'checkin'|'integration'|'derived'|'seed'} source
 */

/**
 * Where an action came from (docs/domain.md, "Action"): the kind, one of
 * ACTION_ORIGINS, and the record it was made for -- the capture, the journal
 * entry -- or null when there is none, as for an answer in the check-in.
 *
 * @typedef {object} ActionOrigin
 * @property {'capture' | 'journal' | 'checkin'} type
 * @property {string | null} id a reference, or null
 */

/**
 * One action made on your behalf, kept so its receipt line survives a
 * refresh and can be undone (docs/domain.md, "Action", "Receipt"). Written
 * by lib/actions/registry.js after the action ran -- `done` -- or after it
 * threw -- `failed` -- or, for a proposal, before it ran -- `proposed`,
 * until accepted or discarded; an action refused before it ran is never stored.
 *
 * Canonical: it says what was made and what undo restores. Nothing else
 * reads it to know a habit's value or a task's band: the record the action
 * wrote is the truth about that.
 *
 * @typedef {object} ActionRecord
 * @property {string} id
 * @property {string} name the action's name in the registry, e.g. "habit.set"
 * @property {Record<string, unknown>} params what it was run with, as parsed;
 *   on a proposal still waiting or discarded, as it was asked
 * @property {string} day the day key it acted on
 * @property {ActionOrigin} origin
 * @property {string | null} recordRef the entity it wrote, or null when it
 *   wrote a field of a daily log
 * @property {unknown} before what undo restores; JSON, null when nothing
 * @property {'done' | 'undone' | 'failed' | 'proposed' | 'discarded'} status
 *   `proposed` waits for you to accept it, and has written nothing (ADR 0080)
 * @property {string | null} error why it failed, when it did
 * @property {string} text the receipt line, as shown
 * @property {string} createdAt
 * @property {string} updatedAt
 * @property {'user'|'capture'|'journal'|'checkin'|'integration'|'derived'|'seed'} source
 */

/**
 * What you wrote, in your own words.
 *
 * The journal is canonical and is never rewritten by the system. Several
 * entries may share a day -- a morning one and an evening one are different
 * thoughts, not a document to be merged.
 *
 * @typedef {object} JournalEntry
 * @property {string} id
 * @property {string} date day key in the user's timezone
 * @property {string} text free-form; no structure is imposed
 * @property {string[]} tags
 * @property {string} saidAt ISO instant; when it was said, the time the screen shows. `date` is this instant's day
 * @property {string} [clientId] the phone's id for the sentence, so a resend is written once
 * @property {string} createdAt ISO instant
 * @property {string} updatedAt ISO instant
 * @property {'user'|'capture'|'journal'|'checkin'|'integration'|'derived'|'seed'} source
 */

/**
 * Something the system claims to know.
 *
 * A memory is DERIVED from something you wrote or said; the journal entry or
 * the capture stays the primary record. That is the whole distinction: the
 * journal is what you wrote, memory is what was extracted from it, and
 * deleting a memory never touches the writing it came from.
 *
 * Rule enforced at the store boundary: a memory whose source is not `user`
 * must carry a `derived_from` link to its origin. There are no orphan
 * memories asserting facts with nothing behind them.
 *
 * `validFrom` / `validUntil` exist because knowledge expires. "Prefers
 * passive investing" was true from a date and may stop being true; without a
 * window the system would keep asserting it forever.
 *
 * @typedef {object} MemoryEntry
 * @property {string} id
 * @property {'fact'|'preference'|'decision'|'context'|'observation'|'event'} type
 * @property {string} content
 * @property {number} confidence 0..1; 1 when you stated it yourself
 * @property {string[]} tags
 * @property {string | null} validFrom day key, or null for "always"
 * @property {string | null} validUntil day key, or null for "still true"
 * @property {number[] | null} embedding reserved; unused on the local path
 * @property {string} createdAt ISO instant
 * @property {string} updatedAt ISO instant
 * @property {'user'|'capture'|'journal'|'checkin'|'integration'|'derived'|'seed'} source
 */

/**
 * A raw thing you said, before anything was made of it.
 *
 * Kept verbatim even after it has been filed, because the filing can be wrong
 * and the sentence cannot. Saved before the classifier runs, so nothing that
 * happens to the classification can lose it. `route` records how the
 * destination was decided; without it, an expired API key looks like a model
 * that quietly got worse.
 *
 * @typedef {object} Capture
 * @property {string} id
 * @property {string} text exactly what arrived, never rewritten
 * @property {string} origin where it came from, one of CAPTURE_ORIGINS: "bar", "shortcut", "telegram"
 * @property {string} [clientId] the client's own id for the sentence, made once; one capture per `(origin, clientId)` (ADR 0033)
 * @property {string} destination one of DESTINATIONS; while `unclassified`, the
 *   one chosen up front, else `memory`
 * @property {'model'|'rules'|'unclassified'} route who decided the destination,
 *   one of CAPTURE_ROUTES: `unclassified` until the classifier answers, which
 *   it may never do (ADR 0037)
 * @property {string} createdAt ISO instant, when the record was written
 * @property {string} saidAt ISO instant, when the sentence was said (ADR 0033); every day the capture decides comes from it
 * @property {string} updatedAt ISO instant
 * @property {'user'|'capture'|'journal'|'checkin'|'integration'|'derived'|'seed'} source
 */

/**
 * A commitment, almost always owed to someone.
 *
 * The single entity behind both the `task` and the `people` capture
 * destinations: both file a task, linked to whoever the sentence names.
 *
 * `band` is what you chose. `bandSetOn` is the day you chose it, and the two
 * together are what make "overdue" derivable: a task still sitting in `today`
 * on a later day is late. Storing `overdue` would let the data disagree with
 * the calendar, which is why the band vocabulary does not contain it.
 *
 * @typedef {object} Task
 * @property {string} id
 * @property {string} title
 * @property {string} note
 * @property {'today'|'week'|'later'} band
 * @property {string} bandSetOn day key the band was chosen for: the day it was
 *   chosen, or for a `today` task said for a day ahead, that day (ADR 0073)
 * @property {'hot'|'warm'|'cold'} temperature
 * @property {string[]} tags
 * @property {number} position order within the band; set by dragging
 * @property {string | null} completedAt ISO instant; completing never deletes
 * @property {string} createdAt ISO instant
 * @property {string} updatedAt ISO instant
 * @property {'user'|'capture'|'journal'|'checkin'|'integration'|'derived'|'seed'} source
 */

/**
 * Where a task shows on the board: its band, or `overdue` once a `today`
 * task's day has passed. Derived, never stored (lib/domain/derive/tasks.js).
 *
 * @typedef {'overdue'|'today'|'week'|'later'} DisplayBand
 */

/**
 * A thing happening at a specific day and time, from a capture with an
 * explicit date and time or from a synced external calendar.
 *
 * Not a Task: a task has no due date by design (see above). Not an Event: an
 * event is a past-tense log, and an appointment is usually in the future.
 * `origin` is set only when a sync wrote or last touched this appointment --
 * the same ExternalOrigin every synced record carries, and the field a
 * re-sync matches against.
 *
 * @typedef {object} Appointment
 * @property {string} id
 * @property {string} title
 * @property {string} date day key
 * @property {string} startTime HH:MM, 24-hour, no timezone -- same posture as a day key
 * @property {string | null} endTime HH:MM, or null when there is no known end
 * @property {string} calendarLabel free text: the calendar it belongs to, not a closed vocabulary
 * @property {string} note yours; a sync never sets it
 * @property {boolean} confirmed false when a sync no longer sees this appointment in the source but kept it for its note/links (ADR 0014)
 * @property {ExternalOrigin | null} origin set when synced from an external calendar
 * @property {string} createdAt ISO instant
 * @property {string} updatedAt ISO instant
 * @property {'user'|'capture'|'journal'|'checkin'|'integration'|'derived'|'seed'} source
 */

/**
 * Someone tasks can be owed to, with enough context to prepare a call.
 * Not a contact book: no pipeline, no deal, no stage.
 *
 * @typedef {object} Person
 * @property {string} id
 * @property {string} name
 * @property {string} organization
 * @property {string} kind free-form: client, friend, supplier
 * @property {string} note
 * @property {string} createdAt ISO instant
 * @property {string} updatedAt ISO instant
 * @property {'user'|'capture'|'journal'|'checkin'|'integration'|'derived'|'seed'} source
 */

/**
 * A promise, not a measurement.
 *
 * This distinction is why goals are stored on their own and never inside a
 * daily log: "I read today" belongs to today and resetting it tomorrow is
 * correct, whereas "sign the contract this week" does not stop existing on
 * Monday morning. Goals are closed by you or removed by you, never by the
 * calendar. No period logic ever acts on them; it may only describe them --
 * a goal past the period its horizon named has *slipped*, counted from
 * `horizonSetOn` and derived, never stored (ADR 0021).
 *
 * `kind: 'project'` is how a goal becomes a container for other work, linked
 * by `belongs_to`. That is deliberately not a separate entity: a project is
 * an objective with children, and a second collection would earn nothing.
 *
 * `progress` is a manual fallback. When a goal is linked to something
 * countable, progress should be derived instead, in
 * lib/domain/derive/goals.js beside slipped; nothing links one yet.
 *
 * @typedef {object} Goal
 * @property {string} id
 * @property {string} name
 * @property {'objective'|'project'} kind
 * @property {'week'|'month'|'open'} horizon a label, never an expiry
 * @property {string} horizonSetOn day key the horizon was chosen on: set
 *   when the goal is made, reset when the horizon changes to a different one
 * @property {boolean} done
 * @property {{ current: number, target: number } | null} progress
 * @property {string | null} targetDate day key, or null
 * @property {string} createdAt ISO instant
 * @property {string} updatedAt ISO instant
 * @property {'user'|'capture'|'journal'|'checkin'|'integration'|'derived'|'seed'} source
 */

/**
 * An ordered, half-open day-key range over which a habit was active. Only
 * the last period in a habit's list may be open (`to: null`) -- archiving
 * closes the current period at today, restoring opens a new one, and the
 * gap in between belongs to no period so it never counts as missed.
 *
 * A period also carries what was expected of the habit while it lasted: the
 * weekdays it was scheduled on and, for a counter, its target. Changing
 * either closes the period and opens a new one, so a past day is always
 * measured against what it had (ADR 0029).
 *
 * @typedef {object} HabitPeriod
 * @property {string} from day key, inclusive
 * @property {string | null} to day key, exclusive; null while still active
 * @property {number[]} days ISO weekdays, 1 (Monday) to 7 (Sunday): at least
 *   one, no repeats, ascending
 * @property {number | null} target counter habits only; null for a check
 */

/**
 * Something you do on set days of the week -- every day unless you say
 * otherwise -- configured in the profile rather than in code. A `check`
 * habit is done or not; a `counter` habit is counted against a target --
 * four glasses of water out of eight.
 *
 * "Archived" is not a field: it is having no open period. See ADR 0015 and
 * lib/domain/derive/habits.js's isActiveOn(). The days and the target are
 * not fields either: they belong to each period (ADR 0029), and the current
 * ones are the last period's -- currentPeriod().
 *
 * A check habit may be **counted from** one time area (ADR 0039): it is then
 * never ticked by hand nor asked on its own, and a day's value is derived
 * from that day's declared time -- `habitValueOn` in
 * lib/domain/derive/habits.js. Habit configuration, not a relation between
 * entities, so a field and not a link.
 *
 * @typedef {object} Habit
 * @property {string} id
 * @property {string} label
 * @property {'check'|'counter'} type
 * @property {HabitPeriod[]} periods ordered, non-overlapping, oldest first
 * @property {string} [countedFrom] one of TIME_AREAS, on a check habit only;
 *   absent for a habit ticked by hand
 */

/**
 * Who the system thinks you are, plus the lists that configure it.
 *
 * Configuration in the sense that cards read it instead of hard-coding it --
 * but personal, so the real one only ever lives in the working data file,
 * never in the seed.
 *
 * `financeCategories` is here for the same reason `habits` is: your
 * categories are yours. "Pizzeria" is not a constant the template ships.
 *
 * @typedef {object} Profile
 * @property {string} name
 * @property {string} role
 * @property {string} city
 * @property {string} focus what today is actually about
 * @property {Habit[]} habits
 * @property {number} calorieTarget
 * @property {string} baseCurrency ISO code; everything is reported in it
 * @property {FinanceCategory[]} financeCategories
 * @property {string | null} financeTrackedSince day key your finance tracking
 *   started on; the history starts at it (ADR 0025), null for unbounded
 * @property {string | null} defaultAccountId the account a finance sentence
 *   that names none is filed on (ADR 0026): open and valued by balance
 * @property {number | null} financeSavingsTarget the target savings rate, a
 *   whole percent from 1 to 99, or null for none (ADR 0045)
 */

/**
 * A bucket for money moving. Yours, not the template's.
 *
 * Two levels (#136): a category may have a parent, which is a top-level
 * category. The kind lives on the top level only -- a subcategory takes its
 * parent's, because it can be derived (rule 6). `fixedCost` is the user's own
 * flag, on either level, and is read from a transaction's own category with
 * no inheritance.
 *
 * @typedef {object} FinanceCategory
 * @property {string} id
 * @property {string} name
 * @property {'income'|'expense'|null} kind null on a subcategory
 * @property {string | null} parentId a top-level category, or null
 * @property {boolean} fixedCost
 * @property {boolean} archived
 */

/**
 * What you ate, filed from a capture into the day it was eaten (ADR 0019).
 * Any number, and the time, may be unknown -- `null`, never zero.
 *
 * @typedef {object} Meal
 * @property {string} id
 * @property {string | null} time HH:MM in the user's timezone; null when unknown
 * @property {string} name
 * @property {number | null} calories its own number, normally the macros at 4/4/9
 * @property {number | null} protein grams
 * @property {number | null} carbs grams
 * @property {number | null} fat grams
 * @property {boolean} estimated cleared once you correct a value by hand
 * @property {string} createdAt ISO instant
 * @property {string} updatedAt ISO instant
 */

/**
 * A measurement you reported, such as a weight.
 *
 * @typedef {object} Measurement
 * @property {string} id
 * @property {string} metric
 * @property {number} value
 * @property {string} unit fixed by the metric, see MEASUREMENT_METRICS
 * @property {string | null} recordedAt ISO instant; unknown when it was moved
 *   to another day with no time said -- the day is the log it sits in
 * @property {string} createdAt ISO instant
 * @property {string} updatedAt ISO instant
 */

/**
 * One calendar day of measurements, keyed by day key.
 *
 * Not a place for anything that must survive the day -- goals in particular
 * do not live here. A day that was never written to reads back as an empty
 * log rather than as missing, so callers can tell "you recorded nothing"
 * apart from "outside the window".
 *
 * @typedef {object} DailyLog
 * @property {string} date YYYY-MM-DD in the user's timezone
 * @property {Record<string, boolean | number>} habits by habit id
 * @property {Meal[]} meals
 * @property {Measurement[]} measurements
 * @property {string[]} notes captures filed here with no card of their own
 * @property {number | null} mood how the day felt, a whole number on the
 *   scale in `limits`, or null when not given (ADR 0035, 0037). Schema v21
 *   renamed the old `rating` to it. A stored log never given one has no key;
 *   every read fills in null.
 * @property {number | null} energy how much energy the day had, on the same
 *   scale and independent of the mood, or null when not given (ADR 0037).
 *   Read-filled the same way.
 * @property {Record<string, number> | null} time the day's time declared
 *   against areas (ADR 0037): null when not declared; otherwise minutes by
 *   area in `TIME_AREAS`, each a multiple of `limits.timeStepMinutes`, an
 *   area with no time having no key -- so `{}` is "declared, nothing".
 *   Read-filled with null the same way.
 * @property {Record<string, import('./habit-skip.js').HabitSkipReason>} skips
 *   by habit id, why a habit scheduled that day and not kept was not kept
 *   (ADR 0037); a habit with no reason has no key. Never beside a complete
 *   value: completing the day clears it. Read-filled with `{}` the same way.
 */

/**
 * Where money sits. Net worth is
 * cash + investment + asset - liability, over the latest observation of each.
 *
 * @typedef {object} FinanceAccount
 * @property {string} id
 * @property {string} name
 * @property {'cash'|'investment'|'asset'|'liability'} kind
 * @property {string} currency ISO code
 * @property {ExternalOrigin | null} origin set when a source owns this account
 * @property {string | null} archivedOn day key it was archived on, null while
 *   open; it counts in net worth on every earlier day it had a value
 * @property {'balance'|'units'} valuation by its balances, or by the units its
 *   trades leave it holding times the latest price; fixed once it has data
 * @property {'standard'|'government_bonds'} taxClass how its gain is taxed
 *   (TAX_CLASSES, ADR 0083); `standard` on every kind but an investment
 * @property {string} createdAt ISO instant
 * @property {string} updatedAt ISO instant
 * @property {'user'|'capture'|'journal'|'checkin'|'integration'|'derived'|'seed'} source
 */

/**
 * What an account was worth at a moment, according to somebody.
 *
 * This is the entity that makes net worth possible, and the reason it cannot
 * be derived from transactions: an investment changes value when the market
 * moves and no transaction happens at all, and a pension or a property never
 * appears in a transaction list in the first place. Balances have to be
 * observed, not computed.
 *
 * Amounts are integers in minor units (cents) to keep money away from
 * floating point. See ADR 0009.
 *
 * @typedef {object} FinanceObservation
 * @property {string} id
 * @property {string} accountId reference to a FinanceAccount
 * @property {'balance'|'position'} kind
 * @property {number} amount minor units. Signed for cash, investment and
 *   asset (an overdraft is negative); for a liability, the positive amount owed
 * @property {string} currency ISO code
 * @property {string} date day key the observation refers to
 * @property {string} observedAt ISO instant
 * @property {ExternalOrigin | null} origin
 * @property {string} createdAt ISO instant
 * @property {string} updatedAt ISO instant
 * @property {'user'|'capture'|'journal'|'checkin'|'integration'|'derived'|'seed'} source
 */

/**
 * A buy or a sell on a holding -- an account valued by units (#116). It
 * changes what you hold, not money in or out: a Trade is not a Transaction,
 * and the cash that paid for it is the transactions piece's to record.
 *
 * @typedef {object} Trade
 * @property {string} id
 * @property {string} accountId reference to a FinanceAccount valued by units
 * @property {string} date day key
 * @property {'buy'|'sell'} direction
 * @property {number} units an integer count of 10^-8 units, positive
 * @property {number} price minor units paid or received per whole unit; it
 *   is also the holding's price on its date
 * @property {number} fee minor units; what it cost, never what it is worth
 * @property {string} currency ISO code, EUR
 * @property {ExternalOrigin | null} origin set when a broker reported it; the
 *   broker owns every field of it and it is not corrected here (ADR 0031)
 * @property {string} createdAt ISO instant
 * @property {string} updatedAt ISO instant
 * @property {'user'|'capture'|'journal'|'checkin'|'integration'|'derived'|'seed'} source
 */

/**
 * What one unit of a holding was worth on a date, typed when there was no
 * trade to say so (#117). A trade's price counts as a price on its date; on
 * a date with both, this one wins.
 *
 * @typedef {object} Price
 * @property {string} id
 * @property {string} accountId reference to a FinanceAccount valued by units
 * @property {string} date day key
 * @property {number} price minor units per whole unit
 * @property {string} currency ISO code, EUR
 * @property {string} createdAt ISO instant
 * @property {string} updatedAt ISO instant
 * @property {'user'|'capture'|'journal'|'checkin'|'integration'|'derived'|'seed'} source
 */

/**
 * The months a movement is counted over (ADR 0052): from one month to
 * another, both included, `from` not after `to`, at most
 * `limits.financeCountedOverMaxMonths` of them.
 *
 * @typedef {object} CountedOver
 * @property {string} from YYYY-MM
 * @property {string} to YYYY-MM
 */

/**
 * Money moving. The flow, as opposed to the stock an observation records.
 *
 * THE AMOUNT IS SIGNED from `accountId`'s side (ADR 0023): negative when money
 * left the account, positive when it came in. Zero is refused.
 *
 * A transaction IS A TRANSFER exactly when it has a `counterAccountId`; the
 * counter account receives `-amount`. Money moved between two accounts you
 * own is neither income nor spending, and counting it doubles your monthly
 * total, so every aggregation excludes it -- and a transfer carries no
 * category. `notCounted` is money that moves a balance but is neither income
 * nor spending either, and every aggregation excludes it too.
 *
 * TWO ZONES OF OWNERSHIP, and getting this wrong is the classic sync bug.
 *
 *   Source-owned  date, amount, currency, description, accountId, origin
 *   Yours         categoryId, counterAccountId, notCounted, countedOver, tags,
 *                 note, links
 *
 * An importer rewrites the first group and MUST NOT touch the second. That is
 * what lets you recategorise a transaction inside PersonalOS, or recognise it
 * as a transfer, and re-run the import tomorrow without losing the work.
 *
 * `countedOver` (ADR 0052) says which months a movement is for -- a salary for
 * three months paid at once -- when that is not the month of its date. Only
 * the flow readings read it, spreading the amount equally over those months;
 * the date stays the day the money moved, and balances follow the date.
 *
 * @typedef {object} Transaction
 * @property {string} id
 * @property {string} date day key
 * @property {number} amount minor units, signed from `accountId`'s side;
 *   never zero
 * @property {string} currency ISO code, EUR
 * @property {string} description as the source wrote it
 * @property {string} accountId the account it left or landed in
 * @property {string | null} counterAccountId yours; set exactly when it is a
 *   transfer, the other account, which receives `-amount`
 * @property {string | null} categoryId yours; null on a transfer
 * @property {boolean} notCounted yours; moves a balance, stays out of every
 *   total
 * @property {CountedOver | null} countedOver yours; the months it counts in,
 *   null for the month of its date (ADR 0052)
 * @property {string[]} tags yours; free text, trimmed, lowercased, each once
 * @property {string} note yours
 * @property {ExternalOrigin | null} origin
 * @property {string} createdAt ISO instant
 * @property {string} updatedAt ISO instant
 * @property {'user'|'capture'|'journal'|'checkin'|'integration'|'derived'|'seed'} source
 */

/**
 * Net worth on a date.
 *
 * Derived from observations -- and yet stored, which is the single documented
 * exception to the no-persisted-derivations rule. The reason is that this is
 * a history you cannot recompute: yesterday's market value is gone tomorrow.
 * Recomputing the series would quietly rewrite your past every time you
 * looked at it. See ADR 0008.
 *
 * @typedef {object} NetWorthSnapshot
 * @property {string} id
 * @property {string} date day key
 * @property {number} netWorth minor units
 * @property {number} cash minor units
 * @property {number} invested minor units
 * @property {number} otherAssets minor units
 * @property {number} liabilities minor units, positive magnitude
 * @property {string} currency base currency at the time
 * @property {Record<string, number>} rates FX used, so the past stays fixed
 * @property {string} notes ambiguities the extraction ran into; you read these
 * @property {string} createdAt ISO instant
 * @property {'user'|'capture'|'journal'|'checkin'|'integration'|'derived'|'seed'} source
 */

/**
 * What an integration did, last time it ran. Feeds the Sources view: a net
 * worth that has not synced in nine days but looks current is the same lie as
 * a classifier that silently fell back to keyword rules.
 *
 * @typedef {object} SyncState
 * @property {string} integration
 * @property {string | null} lastRunAt ISO instant
 * @property {'ok'|'error'|'never'} status
 * @property {string} error empty when status is not 'error'
 * @property {number} itemCount records written by the last successful run
 */

/**
 * One thing that runs on its own, declared in `personalos.config.js`
 * (SCHEDULES). Configuration, not data: nothing about it is stored.
 *
 * @typedef {object} Schedule
 * @property {string} id one of SCHEDULE_IDS
 * @property {string} time HH:MM in USER_TIMEZONE
 * @property {readonly number[]} days ISO weekdays, 1 Monday to 7 Sunday
 * @property {'script'|'small-model'} engine
 * @property {'once'|'same-day'} catchUp
 * @property {'unlocked'} [needs] one of SCHEDULE_NEEDS: a due schedule waits,
 *   with no run recorded, until the machine has it (ADR 0066)
 */

/**
 * The record of one execution of a schedule (ADR 0063). Written once, when
 * the run ends; never edited. Cost in money is not stored -- it is derived
 * from the tokens.
 *
 * @typedef {object} Run
 * @property {string} id
 * @property {string} schedule what it is a run of, one of RUN_SUBJECTS: a
 *   schedule's id or a channel's (ADR 0064)
 * @property {import('../../personalos.config.js').RunStarter} startedBy
 * @property {'script'|'small-model'|'strong-model'} engine one of RUN_ENGINES
 * @property {string} startedAt ISO instant
 * @property {number} durationMs
 * @property {'ok'|'failed'|'skipped'} outcome
 * @property {string} reason the error of a failed run, why a skipped one
 *   was; a short code or sentence, empty for an ok run with nothing to say
 * @property {Record<string, number>} wrote counts by kind (RUN_WRITE_KINDS)
 * @property {string | null} model the model of a small-model run, else null
 * @property {number | null} inputTokens
 * @property {number | null} outputTokens
 * @property {string} [about] the day a run that sent a message was about
 *   (ADR 0068); only on such a run
 * @property {number} [messageId] the channel's id of the message it sent, so
 *   a reply to it is recognised; only on such a run
 * @property {string} createdAt ISO instant
 */

export {};
