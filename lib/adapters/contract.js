/**
 * The contract every storage adapter must satisfy.
 *
 * The one architectural rule of this project is that all reads and writes go
 * through a single module, so that swapping a JSON file for Postgres is a
 * rewrite of that module and not of the application. This file is what makes
 * the rule checkable rather than aspirational: it names the operations in
 * terms of the domain -- getTasks, createLink, getDailyLog -- never in terms
 * of storage, and the shared suite in tests/store/ runs against any adapter
 * claiming to implement it.
 *
 * When the Supabase adapter arrives, it implements this list and the existing
 * suite answers "is it equivalent?" directly. Nothing above the adapter needs
 * to know which one is loaded.
 *
 * lib/store.js re-exports every method below as a bare, detached reference
 * (`export const getTasks = adapter.getTasks`), which is what lets it stay a
 * flat list of functions instead of a wrapper object. That only works because
 * the JSON adapter never reads `this` -- every method closes over module-level
 * state in lib/adapters/json/file.js instead. An adapter that needs `this`
 * (a class wrapping a client, say) must bind its own methods before exporting
 * them (arrow-function fields, or binding in its constructor); the contract
 * does not do it for you.
 */

/**
 * @typedef {import('../domain/types.js').Link} Link
 * @typedef {import('../domain/types.js').Event} Event
 * @typedef {import('../domain/types.js').JournalEntry} JournalEntry
 * @typedef {import('../domain/types.js').MemoryEntry} MemoryEntry
 * @typedef {{ type: unknown, content: unknown, updatedAt: unknown }} AcceptedProposal
 *   a proposal as you accepted it -- your type and wording -- and the
 *   `updatedAt` of the journal entry it was read from, as the screen saw it;
 *   unchecked until the adapter checks it
 * @typedef {import('../domain/types.js').Task} Task
 * @typedef {import('../domain/types.js').Appointment} Appointment
 * @typedef {import('../domain/types.js').Person} Person
 * @typedef {import('../domain/types.js').Goal} Goal
 * @typedef {import('../domain/types.js').Review} Review
 * @typedef {import('../domain/types.js').Experiment} Experiment
 * @typedef {import('../domain/types.js').Commitment} Commitment
 * @typedef {import('../domain/types.js').Insight} Insight
 * @typedef {import('../domain/types.js').WellbeingCheck} WellbeingCheck
 * @typedef {import('../domain/types.js').ReadingSession} ReadingSession
 * @typedef {import('../domain/types.js').VoiceNote} VoiceNote
 * @typedef {import('../domain/types.js').ActionRecord} ActionRecord
 * @typedef {import('../domain/types.js').Capture} Capture
 * @typedef {import('../domain/types.js').Profile} Profile
 * @typedef {import('../domain/types.js').Habit} Habit
 * @typedef {import('../domain/types.js').DailyLog} DailyLog
 * @typedef {import('../domain/types.js').Meal} Meal
 * @typedef {import('../domain/types.js').Measurement} Measurement
 * @typedef {import('../domain/types.js').FinanceAccount} FinanceAccount
 * @typedef {import('../domain/types.js').FinanceObservation} FinanceObservation
 * @typedef {import('../domain/types.js').Trade} Trade
 * @typedef {import('../domain/types.js').Price} Price
 * @typedef {import('../domain/types.js').FinanceCategory} FinanceCategory
 * @typedef {import('../domain/types.js').Transaction} Transaction
 * @typedef {import('../domain/types.js').NetWorthSnapshot} NetWorthSnapshot
 * @typedef {import('../domain/types.js').SyncState} SyncState
 * @typedef {import('../domain/types.js').Run} Run
 */

/**
 * @typedef {object} LinkQuery
 * @property {string} [from] reference
 * @property {string} [to] reference
 * @property {string} [rel] one of LINK_RELS
 */

/**
 * @typedef {object} StoreAdapter
 * @property {string} name
 *
 * @property {() => Promise<Profile>} getProfile
 * @property {(patch: Partial<Profile>) => Promise<Profile>} updateProfile
 *
 * @property {(input: { label: string, type: 'check' | 'counter', target: number | null, days?: number[], countedFrom?: string | null }) => Promise<Habit>} createHabit
 *   appends a habit with a server-assigned id and one period open at today,
 *   carrying its days -- ISO weekdays, every day when omitted -- and the
 *   target. `countedFrom`, one of `TIME_AREAS` on a check only, counts it
 *   from that area's declared time (ADR 0039); null or omitted is ticked by
 *   hand, stored as no key.
 * @property {(id: string, patch: { label?: string, target?: number, days?: number[], archived?: boolean, countedFrom?: string | null }) => Promise<Habit>} updateHabit
 *   `type` is not patchable -- it decides how every logged day is read.
 *   `archived` is not stored: true closes the open period at today, false
 *   opens a new one with the last period's days and target (ADR 0015), and
 *   either is a no-op when already so. Different `days` or `target` -- or
 *   both, as one change -- close the open period at today and open one from
 *   today, or amend the open period if it began today -- back to the
 *   morning's, the morning's period reopens; the same ones are a no-op, and
 *   a change on an archived habit, or in the same patch as `archived`, is
 *   refused (ADR 0029). `countedFrom` is checked as on create, and null
 *   takes it back to ticked by hand; it applies to every day, past ones
 *   included, since a day's value is derived when read (ADR 0039).
 * @property {(ids: string[]) => Promise<Habit[]>} reorderHabits
 *   the array is the order; `ids` must be an exact permutation of the
 *   existing ids, so a reorder can neither drop nor invent a habit.
 *
 * @property {() => Promise<Task[]>} getTasks
 * @property {(id: string) => Promise<Task | null>} getTask
 * @property {(input: object) => Promise<Task>} createTask
 * @property {(id: string, patch: object) => Promise<Task>} updateTask
 * @property {(id: string) => Promise<void>} deleteTask
 *
 * @property {() => Promise<Appointment[]>} getAppointments
 * @property {(id: string) => Promise<Appointment | null>} getAppointment
 * @property {(input: object) => Promise<Appointment>} createAppointment
 * @property {(id: string, patch: object) => Promise<Appointment>} updateAppointment
 * @property {(id: string) => Promise<void>} deleteAppointment
 * @property {(input: object) => Promise<Appointment>} upsertAppointmentByOrigin
 *
 * @property {() => Promise<Person[]>} getPeople
 * @property {(id: string) => Promise<Person | null>} getPerson
 * @property {(input: object) => Promise<Person>} createPerson
 * @property {(id: string, patch: object) => Promise<Person>} updatePerson
 *
 * @property {() => Promise<Goal[]>} getGoals
 * @property {(id: string) => Promise<Goal | null>} getGoal
 * @property {(input: object) => Promise<Goal>} createGoal
 * @property {(id: string, patch: object) => Promise<Goal>} updateGoal
 * @property {(id: string) => Promise<void>} deleteGoal
 *
 * @property {() => Promise<Review[]>} getReviews every review, oldest period first
 * @property {(period: string, from: string) => Promise<Review | null>} getReview
 * @property {(input: object) => Promise<Review>} saveReview
 * @property {(period: string, from: string) => Promise<boolean>} deleteReview
 *
 * @property {() => Promise<Experiment[]>} getExperiments every experiment, earliest first day first (ADR 0089)
 * @property {(id: string) => Promise<Experiment | null>} getExperiment
 * @property {(input: object) => Promise<Experiment>} declareExperiment
 *   a change, what it watches, its first and last day; starts today or within
 *   `limits.experimentStartWithinDays`, never before today, and shares no day
 *   with another experiment
 * @property {(id: string, patch: object) => Promise<Experiment>} updateExperiment
 *   while open: the change, the measure, the last day (never before today),
 *   the first day while it has not started; once closed: the verdict and note
 * @property {(id: string, input: object) => Promise<Experiment>} closeExperiment
 *   a review's verdict and note, on a day it has started; ended early when
 *   before its last day
 * @property {(id: string) => Promise<boolean>} deleteExperiment
 *
 * @property {() => Promise<Commitment[]>} getCommitments every if-then commitment, oldest first (ADR 0090)
 * @property {(id: string) => Promise<Commitment | null>} getCommitment
 * @property {(input: object) => Promise<Commitment>} createCommitment
 *   its "if" and "then", and the open goal it protects, linked `protects`
 *   in the same write
 * @property {(id: string, patch: object) => Promise<Commitment>} updateCommitment
 *   the "if" and the "then", while it is not dropped
 * @property {(id: string) => Promise<Commitment>} dropCommitment once, today
 * @property {(id: string) => Promise<boolean>} deleteCommitment with its links
 *
 * @property {(query?: { week?: string }) => Promise<Insight[]>} getInsights
 *   the items of the weekly reading you kept or discarded, oldest first,
 *   optionally of one week (ADR 0091)
 * @property {(input: object) => Promise<Insight>} saveInsight
 *   one item, kept or discarded, for a Monday; the same words for the same
 *   week are one item, whose status the latest save sets
 * @property {(id: string) => Promise<boolean>} deleteInsight
 *
 * @property {() => Promise<WellbeingCheck[]>} getWellbeingChecks every month's WHO-5, oldest first (ADR 0092)
 * @property {(input: object) => Promise<WellbeingCheck>} saveWellbeingCheck
 *   a month's five answers, 0 to 5; answering again corrects it; never a month to come
 * @property {(month: string) => Promise<boolean>} deleteWellbeingCheck
 *
 * @property {() => Promise<VoiceNote[]>} getVoiceNotes every voice note kept, oldest said first (ADR 0093)
 * @property {(id: string) => Promise<VoiceNote | null>} getVoiceNote
 * @property {(input: object) => Promise<{ note: VoiceNote, created: boolean }>} keepVoiceNote
 *   records an audio file already written: its file, media type, origin,
 *   clientId and when it was said. One per origin and clientId: a second
 *   with the same pair writes nothing and answers with the first
 * @property {(id: string, patch: { filedAt?: string | null, failure?: string | null }) => Promise<VoiceNote>} updateVoiceNote
 *   whether it was filed, and why it was not
 *
 * @property {() => Promise<ReadingSession[]>} getReadingSessions every imported reading, oldest first (ADR 0110)
 * @property {(inputs: object[]) => Promise<{ created: number, updated: number, unchanged: number }>} upsertReadingSessionsByOrigin
 *   a whole import in one write, matched by origin; one bad session refuses them all
 *
 * @property {(input: object) => Promise<ActionRecord>} createActionRecord
 *   keeps one action made on your behalf (ADR 0037): its name, params, day,
 *   origin -- a kind in `ACTION_ORIGINS` and a reference or null -- the
 *   record it wrote or null, what undo restores, its receipt text, and
 *   `done`, `failed` or `proposed`, a failed one with its error. `params` and `before`
 *   are kept as JSON and come back as they read back
 * @property {(id: string, patch: { status?: 'undone' | 'done' | 'discarded', error?: string | null, params?: Record<string, unknown>, recordRef?: string | null, before?: unknown }) => Promise<ActionRecord>} updateActionRecord
 *   the changes a record takes, checked in the same write: `done` to
 *   `undone`; a proposal, `proposed`, to `done` with what it wrote, or to
 *   `discarded` (ADR 0080). Any other move is refused
 * @property {(id: string) => Promise<ActionRecord | null>} getActionRecord
 * @property {(options?: { day?: string, origin?: { type: string, id?: string | null }, limit?: number }) => Promise<ActionRecord[]>} getActionRecords
 *   newest first; by the day acted on, by origin -- its kind, and its id
 *   when one is given, null included -- and capped
 *
 * @property {(query: LinkQuery) => Promise<Link[]>} getLinks
 * @property {(input: object) => Promise<Link>} createLink
 * @property {(id: string) => Promise<void>} deleteLink
 * @property {(ref: string) => Promise<void>} deleteLinksFor
 *
 * @property {(options?: { limit?: number }) => Promise<Capture[]>} getCaptures
 * @property {(id: string) => Promise<Capture | null>} getCapture
 * @property {(origin: string, clientId: string) => Promise<Capture | null>} findCaptureByClientId the capture already held for this `(origin, clientId)` pair, or null; the one definition `createCaptureOnce` also uses
 * @property {(input: object) => Promise<Capture>} createCapture the existing capture when its `(origin, clientId)` pair is already held (ADR 0033)
 * @property {(input: object) => Promise<{ capture: Capture, created: boolean }>} createCaptureOnce the same, saying whether it wrote; the pair is checked inside the write that creates
 * @property {(id: string, patch: object) => Promise<Capture>} updateCapture `destination`, and `route` (`model` or `rules`) only on an `unclassified` capture -- a route is written once, checked inside the write
 * @property {(id: string) => Promise<void>} deleteCapture
 *
 * @property {(options?: { limit?: number, type?: string }) => Promise<MemoryEntry[]>} getMemoryEntries
 * @property {(input: object) => Promise<MemoryEntry>} createMemoryEntry
 * @property {(id: string, patch: object) => Promise<MemoryEntry>} updateMemoryEntry
 * @property {(id: string) => Promise<void>} deleteMemoryEntry
 *
 * @property {(query: string, options?: { limit?: number }) => Promise<import('../domain/search.js').SearchHit[]>} search
 *   full-text search (ADR 0087): the journal, memories, captures, tasks,
 *   reviews, goals, appointments and people whose text holds every word of
 *   the query, each as the start of a word, case and accents ignored;
 *   newest day first, at most `limit` (`limits.searchResults` by default).
 *   A query with no word finds nothing. SQLite answers from its index, the
 *   JSON file by scanning, with the same result
 * @property {(from: string, to: string) => Promise<JournalEntry[]>} getJournalEntries
 * @property {(id: string) => Promise<JournalEntry | null>} getJournalEntry
 * @property {(input: object) => Promise<JournalEntry>} createJournalEntry
 * @property {(clientId: string) => Promise<JournalEntry | null>} findJournalEntryByClientId the entry already held for this `clientId`, or null, for a caller that wants to look before it files
 * @property {(input: object) => Promise<{ entry: JournalEntry, created: boolean }>} createJournalEntryOnce the same, saying whether it wrote; a repeated `clientId` is checked inside the write that creates
 * @property {(id: string, patch: object) => Promise<JournalEntry>} updateJournalEntry
 * @property {(id: string) => Promise<void>} deleteJournalEntry
 * @property {(entryId: string, proposal: AcceptedProposal) => Promise<MemoryEntry>} createMemoryFromJournalEntry
 *   a proposal accepted: refused unless the entry still exists and its
 *   `updatedAt` is the one seen, checked in the same write (ADR 0027)
 *
 * @property {(options?: { from?: string, to?: string, limit?: number }) => Promise<Event[]>} getEvents
 * @property {(input: object) => Promise<Event>} recordEvent
 *
 * @property {(dayKey: string) => Promise<DailyLog>} getDailyLog
 * @property {(dayKey: string, patch: object) => Promise<DailyLog>} updateDailyLog
 *   merges `habits`, `meals`, `measurements` or `notes` into the day; a
 *   habits patch that makes a habit complete clears its skip reason, and
 *   one that gives a habit counted from a time area a new value is refused
 * @property {(from: string, to: string) => Promise<DailyLog[]>} getDailyLogs
 * @property {() => Promise<string[]>} getLoggedDays every day key that holds a
 *   log, oldest first -- what lets a reader take the whole archive, since
 *   `getDailyLogs` needs a range and an unrecorded day reads back empty
 * @property {(input: object) => Promise<Meal>} createMeal adds one meal to
 *   the day in `input.date` (a day key no later than today); numbers are
 *   non-negative integers or null, time HH:MM or null
 * @property {(id: string) => Promise<Meal | null>} getMeal finds the meal in
 *   whichever day holds it
 * @property {(id: string, patch: object) => Promise<Meal>} updateMeal a hand
 *   correction: name, time and the four numbers; a macro change recomputes
 *   calories unless calories are in the same patch; always clears
 *   `estimated`
 * @property {(id: string) => Promise<void>} deleteMeal removes the meal and
 *   every link to or from it
 * @property {(input: object) => Promise<Measurement>} createMeasurement adds
 *   one measurement to the day in `input.date` (no later than today); `metric`
 *   from MEASUREMENT_METRICS, which also fixes the unit; `value` positive;
 *   `recordedAt` an instant or null
 * @property {(id: string) => Promise<Measurement | null>} getMeasurement
 *   finds the measurement in whichever day holds it
 * @property {(id: string) => Promise<void>} deleteMeasurement removes it and
 *   every link to or from it
 * @property {(input: { date: string, habitId: string, value: boolean | number }) => Promise<DailyLog>} logHabitValue
 *   writes one habit's value for one day, atomically merged into that day's
 *   habits record so two habits logged at once never clobber each other;
 *   rejects an unknown habit, a wrong value type, a future day, and a day the
 *   habit was not active, and a habit counted from a time area (ADR 0039),
 *   with a sentence that says so. Records `habit.ticked` exactly when this write
 *   moves the habit's day from not complete to complete, and clears that
 *   habit's skip reason for the day when the value makes it complete.
 * @property {(input: { date: string, habitId: string }) => Promise<DailyLog>} clearHabitValue
 *   takes one habit's value for one day back to not recorded -- no key, not
 *   `false` or 0 -- leaving every other value and the skip reasons. Refuses a
 *   future day and an unknown habit; writes no event, and nothing when the
 *   habit had no value that day. What an action's undo restores (ADR 0037)
 * @property {(input: { date: string, habitId: string, reason: import('../domain/habit-skip.js').HabitSkipReason | null }) => Promise<DailyLog>} setHabitSkip
 *   gives one habit's day its skip reason (ADR 0037), or clears it with
 *   null. Refuses a future day, an unknown habit, a reason not in
 *   `HABIT_SKIP_REASONS` (`isHabitSkipReason`), and -- for a reason, not a
 *   clear -- a day the habit was not scheduled under the period that day had
 *   and a day it was complete (`takesSkipReason`, on the day's value as
 *   `habitValueOn` reads it). Touches nothing else and
 *   writes no event; a clear with nothing to clear writes nothing.
 * @property {(input: { date: string, mood: number | null }) => Promise<DailyLog>} setDayMood
 *   sets or clears one day's mood, touching nothing else and writing no
 *   event; refuses a future day and anything but a whole number on the
 *   scale or null (`isDayReading`)
 * @property {(input: { date: string, energy: number | null }) => Promise<DailyLog>} setDayEnergy
 *   the same for the day's energy, which is independent of its mood
 * @property {(input: { date: string, area: string, minutes: number }) => Promise<DailyLog>} setDayTime
 *   sets one area's minutes for one day, absolute -- the same call twice
 *   never doubles them -- declaring the day if it was not; 0 removes the
 *   area's key and leaves the day declared. Touches nothing else but the
 *   skip reasons of habits the time now keeps (ADR 0039), as every time
 *   write does, and writes no event; refuses a future day, an area not in
 *   `TIME_AREAS` and minutes
 *   that are not a multiple of the step from 0 to `limits.timeAreaMaxMinutes`
 *   (`isTimeArea`, `isTimeMinutes`)
 * @property {(input: { date: string }) => Promise<DailyLog>} declareNoTime
 *   declares a day not declared yet as one with nothing (`{}`); a day
 *   already declared is left as it is, so minutes are never wiped by it.
 *   Refuses a future day
 * @property {(input: { date: string }) => Promise<DailyLog>} clearDayTime
 *   takes a day back to not declared (null), minutes and all. Refuses a
 *   future day
 *
 * @property {() => Promise<FinanceAccount[]>} getAccounts
 * @property {(id: string) => Promise<FinanceAccount | null>} getAccount
 * @property {(input: object) => Promise<FinanceAccount>} createAccount
 *   EUR only; an investment chooses its `valuation`, any other kind is
 *   valued by balance
 * @property {(id: string, patch: object) => Promise<FinanceAccount>} updateAccount
 *   `archived` is not stored: true sets `archivedOn` to today unless it is
 *   already set, false clears it. `valuation` and `kind` are fixed once the
 *   account has a balance, a trade or a price
 * @property {(id: string, day: string | null) => Promise<FinanceAccount>} setSyncedAccountArchivedOn
 *   a sync's archive of its own holding on the day it chose (the day the
 *   units ran out), not today; null restores. The day is then
 *   `account.archivedOn`, as with updateAccount. Refused on an account with
 *   no origin, and on a day before a trade or transaction of the account
 * @property {(id: string) => Promise<void>} deleteAccount removes the
 *   account, its observations and every link to them; refused while a
 *   transaction belongs to it -- archive it instead
 *
 * @property {(options?: { accountId?: string, from?: string, to?: string }) => Promise<FinanceObservation[]>} getObservations
 * @property {(input: object) => Promise<FinanceObservation>} upsertSyncedBalance
 *   a synced cash account's balance from its source: one per account per
 *   day, a second for the same day corrects the first (a zero is kept);
 *   refused on an account with no origin. Typing, correcting or deleting a
 *   balance on a synced account is refused
 * @property {(input: object) => Promise<FinanceObservation>} recordObservation
 *   EUR only, on an account valued by balance; a liability's amount is the
 *   positive amount owed
 * @property {(id: string, patch: object) => Promise<FinanceObservation>} updateObservation
 *   a hand correction of `amount` and `date`, under the same sign rule
 * @property {(id: string) => Promise<void>} deleteObservation removes it and
 *   every link to or from it
 *
 * @property {(options?: { accountId?: string }) => Promise<Trade[]>} getTrades
 * @property {(input: object) => Promise<Trade>} createTrade a buy or a sell
 *   on an account valued by units: integer units (10^-8) and cents, EUR;
 *   refused when the units held would go below zero on any day
 * @property {(id: string, patch: object) => Promise<Trade>} updateTrade a
 *   hand correction of date, direction, units, price and fee; refused when
 *   the holding's trades would then go below zero on any day
 * @property {(id: string) => Promise<void>} deleteTrade refused when a later
 *   sell depends on it; removes every link to or from it
 * @property {(input: object) => Promise<Trade>} upsertTradeByOrigin a source's
 *   trade, matched on (origin.source, origin.externalId): created the first
 *   time, overwritten whole after (the source owns every field, ADR 0031).
 *   Refused, like createTrade, when the units held would go below zero on
 *   any day; the only write path onto a synced account's trades
 * @property {(input: { accountId: string, source: string, trades: object[] }) => Promise<{ created: number, updated: number, removed: number, unchanged: number }>} replaceSyncedTrades
 *   a source's whole set of trades for one synced holding, applied
 *   together: matched on (source, externalId), created / changed / removed
 *   so the holding mirrors the set, a row that did not change left
 *   untouched (a second identical run writes nothing). The below-zero
 *   refusal is judged once, after the whole set; another source's trades on
 *   the holding stay. Refused on an account with no origin
 * @property {(options?: { accountId?: string }) => Promise<Price[]>} getPrices
 * @property {(input: object) => Promise<Price>} recordPrice what one unit of
 *   a holding was worth on a date, in cents, EUR; one per holding per day --
 *   a second for the same day corrects the first
 * @property {(input: object) => Promise<Price>} upsertSyncedPrice a synced
 *   holding's price from its source: one per holding per day, a second for
 *   the same day corrects the first; refused on an account with no origin
 * @property {(id: string, patch: object) => Promise<Price>} updatePrice a hand
 *   correction of date and price; refused onto a day that already has one
 * @property {(id: string) => Promise<void>} deletePrice
 *
 * @property {(id: string) => Promise<FinanceCategory | null>} getFinanceCategory
 * @property {(input: object) => Promise<FinanceCategory>} createFinanceCategory
 *   a top-level category with its kind, or a subcategory under a top-level
 *   one, taking its kind (#136)
 * @property {(id: string, patch: object) => Promise<FinanceCategory>} updateFinanceCategory
 *   name, fixedCost, archived; kind at the top level while unused; parentId
 *   to another parent of the same kind -- never a third level
 * @property {(id: string) => Promise<void>} deleteFinanceCategory refused
 *   while it or a subcategory is in use; its subcategories go with it
 *
 * @property {(options?: { from?: string, to?: string, limit?: number }) => Promise<Transaction[]>} getTransactions
 *   newest first by date; on one day, the one recorded last first
 * @property {(id: string) => Promise<Transaction | null>} getTransaction
 * @property {(input: object) => Promise<Transaction>} createTransaction a
 *   signed amount, never zero; a transfer when it has a counter account, which
 *   must exist, differ from the account and carry no category; refused after
 *   either account was archived (ADR 0023)
 * @property {(id: string, patch: object) => Promise<Transaction>} updateTransaction
 *   any field, under the same rules; choosing a counter account clears the
 *   category
 * @property {(id: string) => Promise<void>} deleteTransaction
 * @property {(input: object) => Promise<Transaction>} upsertTransactionByOrigin
 *   rewrites only the source's zone -- date, amount, currency, description,
 *   accountId, origin -- never categoryId, counterAccountId, notCounted,
 *   countedOver (ADR 0052), tags, note or links
 *
 * @property {(options?: { limit?: number }) => Promise<NetWorthSnapshot[]>} getSnapshots
 * @property {(input: object) => Promise<NetWorthSnapshot>} recordSnapshot
 *
 * @property {() => Promise<SyncState[]>} getSyncStates
 * @property {(integration: string, patch: object) => Promise<SyncState>} updateSyncState
 *
 * @property {(options?: { schedule?: string, limit?: number }) => Promise<Run[]>} getRuns
 *   newest start first (ADR 0063)
 * @property {(input: object) => Promise<Run>} recordRun writes a finished run
 *   once: schedule, starter, engine, outcome and every kind in `wrote` are
 *   checked against the closed lists; a cost is refused
 * @property {(before: string) => Promise<number>} removeRunsBefore removes the
 *   runs that started before an ISO instant; returns how many
 *
 * @property {() => Promise<{ backupPath: string, removed: { accounts: number, observations: number, trades: number, prices: number, transactions: number, snapshots: number, links: number } }>} removeDemoFinance
 *   a cleanup the user runs by hand (#112): backs the data up, then removes
 *   the finance rows the seed put there -- by id or `source: 'seed'` -- with
 *   everything on a removed account and every link to a removed row. Finance
 *   categories and every non-finance row stay. A second run removes nothing.
 * @property {() => Promise<boolean>} hasDemoFinance whether any of those
 *   rows are left -- the statement and ledger imports refuse to write while they are
 * @property {(label: string) => Promise<{ backupPath: string }>} backupData
 *   copies the data aside before a change the user runs by hand that is made
 *   of many writes
 * @property {(destination: string, folderName: string, options?: { key?: string | null }) => Promise<void>} backupTo
 *   the nightly backup (#288): the data and the finance folder copied to
 *   `<destination>/<folderName>`, replacing that folder; the data is copied
 *   inside the write queue. A failure leaves the destination as it was.
 *   With a `key` every file is sealed with it and checked to open again
 *   (ADR 0109), and nothing in the clear touches the destination
 * @property {(destination: string) => Promise<string[]>} listBackups the
 *   backup folders in a destination -- only ones the backup made
 * @property {(destination: string, folderNames: string[]) => Promise<number>} removeBackups
 *   removes backup folders by name; a name the backup did not make is refused
 * @property {() => Promise<string | null>} reset throws the working data away
 *   and rebuilds it from the seed; returns where the discarded data was
 *   backed up, or null when there was nothing to protect
 * @property {(destination: string, options: { write: boolean }) => Promise<{ from: string, to: string, entries: string[] }>} moveData
 *   moves the data out of its directory to an absolute `destination` outside
 *   the repository (ADR 0085): the plan, or with `write` the move -- every
 *   file copied and compared before an original is removed, and a marker
 *   left behind that refuses a fresh start there. Refused into the
 *   repository, onto itself or into a directory that holds anything
 * @property {(to: 'json' | 'sqlite', options: { write: boolean }) => Promise<{ from: string, to: string, records: number, asidePath: string | null }>} convertStorage
 *   moves the data from one storage to the other in the same data directory
 *   (ADR 0086): the plan, or with `write` the conversion -- written whole,
 *   read back and compared, then the source put aside and a marker left that
 *   stops a command still on the old storage. Refused when the source has no
 *   data or the target already has some
 * @property {() => string} describeStorage a human-readable location for this
 *   adapter's data, safe to print (e.g. a file path); never a credential
 */

/**
 * Every method a StoreAdapter must expose. Kept as data so it can be asserted
 * at load time and iterated by the shared test suite.
 *
 * @type {readonly string[]}
 */
export const ADAPTER_METHODS = Object.freeze([
  'getProfile', 'updateProfile',
  'createHabit', 'updateHabit', 'reorderHabits',
  'getTasks', 'getTask', 'createTask', 'updateTask', 'deleteTask',
  'getAppointments', 'getAppointment', 'createAppointment', 'updateAppointment', 'deleteAppointment',
  'upsertAppointmentByOrigin',
  'getPeople', 'getPerson', 'createPerson', 'updatePerson',
  'getGoals', 'getGoal', 'createGoal', 'updateGoal', 'deleteGoal',
  'getReviews', 'getReview', 'saveReview', 'deleteReview',
  'getExperiments', 'getExperiment', 'declareExperiment', 'updateExperiment', 'closeExperiment', 'deleteExperiment',
  'getCommitments', 'getCommitment', 'createCommitment', 'updateCommitment', 'dropCommitment', 'deleteCommitment',
  'getInsights', 'saveInsight', 'deleteInsight',
  'getWellbeingChecks', 'saveWellbeingCheck', 'deleteWellbeingCheck',
  'getVoiceNotes', 'getVoiceNote', 'keepVoiceNote', 'updateVoiceNote',
  'getReadingSessions', 'upsertReadingSessionsByOrigin',
  'createActionRecord', 'updateActionRecord', 'getActionRecord', 'getActionRecords',
  'getLinks', 'createLink', 'deleteLink', 'deleteLinksFor',
  'getCaptures', 'getCapture', 'findCaptureByClientId', 'createCapture', 'createCaptureOnce', 'updateCapture', 'deleteCapture',
  'getMemoryEntries', 'createMemoryEntry', 'updateMemoryEntry', 'deleteMemoryEntry',
  'search', 'getJournalEntries', 'getJournalEntry', 'createJournalEntry', 'findJournalEntryByClientId', 'createJournalEntryOnce', 'updateJournalEntry',
  'deleteJournalEntry', 'createMemoryFromJournalEntry',
  'getEvents', 'recordEvent',
  'getDailyLog', 'updateDailyLog', 'getDailyLogs', 'getLoggedDays', 'logHabitValue', 'clearHabitValue', 'setHabitSkip',
  'setDayMood', 'setDayEnergy',
  'setDayTime', 'declareNoTime', 'clearDayTime',
  'createMeal', 'getMeal', 'updateMeal', 'deleteMeal',
  'createMeasurement', 'getMeasurement', 'deleteMeasurement',
  'getAccounts', 'getAccount', 'createAccount', 'updateAccount', 'setSyncedAccountArchivedOn', 'deleteAccount',
  'getObservations', 'recordObservation', 'upsertSyncedBalance', 'updateObservation', 'deleteObservation',
  'getTrades', 'createTrade', 'updateTrade', 'deleteTrade', 'upsertTradeByOrigin', 'replaceSyncedTrades',
  'getPrices', 'recordPrice', 'updatePrice', 'deletePrice', 'upsertSyncedPrice',
  'getFinanceCategory', 'createFinanceCategory', 'updateFinanceCategory', 'deleteFinanceCategory',
  'getTransactions', 'getTransaction', 'createTransaction', 'updateTransaction', 'deleteTransaction',
  'upsertTransactionByOrigin',
  'getSnapshots', 'recordSnapshot',
  'getSyncStates', 'updateSyncState',
  'getRuns', 'recordRun', 'removeRunsBefore',
  'removeDemoFinance', 'hasDemoFinance', 'backupData', 'backupTo', 'listBackups', 'removeBackups',
  'reset', 'moveData', 'convertStorage', 'describeStorage',
]);

/**
 * Fails loudly at load time rather than at the first call from a card.
 *
 * @param {Record<string, unknown>} adapter
 * @returns {void}
 */
export function assertImplementsContract(adapter) {
  const missing = ADAPTER_METHODS.filter((method) => typeof adapter[method] !== 'function');
  if (missing.length > 0) {
    throw new Error(
      'storage adapter ' +
        String(adapter.name ?? 'unknown') +
        ' does not implement: ' +
        missing.join(', ')
    );
  }
}
