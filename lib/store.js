/**
 * The only way into the data. Nothing else may reach storage.
 *
 * No component and no route handler reads or writes records directly: they
 * ask this module. That is the one architectural rule of the project, and it
 * is what makes the move from a JSON file to Postgres a rewrite of one
 * adapter instead of an archaeology expedition through every component.
 *
 * The functions below are the domain -- getTasks, createJournalEntry,
 * getTasksForPerson -- never storage primitives. If you find yourself wanting
 * to export the raw document from here, that is the signal that a domain
 * operation is missing.
 *
 * Server only: it reaches the filesystem and the environment.
 */

import { assertImplementsContract } from './adapters/contract.js';
export { onStoreChange } from './changes.js';
import { jsonAdapter } from './adapters/json/index.js';
import { formatTimeInZone, toDayKey } from './domain/dates.js';
import { personNamedIn } from './domain/people.js';
import { isMovableAccount } from './domain/derive/finance.js';
import { refundPairs } from './domain/derive/refunds.js';
import { refType } from './domain/refs.js';
import { DESTINATIONS, TASK_DESTINATIONS } from '../personalos.config.js';

/**
 * Exactly one adapter is active per deployment. The database adapter of the
 * guide's full path plugs in here, implementing the same contract, and
 * nothing above this line changes.
 *
 * @type {import('./adapters/contract.js').StoreAdapter}
 */
const adapter = jsonAdapter;

assertImplementsContract(adapter);

/** Which storage is active. Useful in diagnostics, never in business logic. */
export const storageName = adapter.name;

export const getProfile = adapter.getProfile;
export const updateProfile = adapter.updateProfile;

export const createHabit = adapter.createHabit;
export const updateHabit = adapter.updateHabit;
export const reorderHabits = adapter.reorderHabits;

export const getTasks = adapter.getTasks;
export const getTask = adapter.getTask;
export const createTask = adapter.createTask;
export const updateTask = adapter.updateTask;
export const deleteTask = adapter.deleteTask;

export const getAppointments = adapter.getAppointments;
export const getAppointment = adapter.getAppointment;
export const createAppointment = adapter.createAppointment;
export const updateAppointment = adapter.updateAppointment;
export const deleteAppointment = adapter.deleteAppointment;
export const upsertAppointmentByOrigin = adapter.upsertAppointmentByOrigin;

export const getPeople = adapter.getPeople;
export const getPerson = adapter.getPerson;
export const createPerson = adapter.createPerson;
export const updatePerson = adapter.updatePerson;

export const getGoals = adapter.getGoals;
export const getGoal = adapter.getGoal;
export const createGoal = adapter.createGoal;
export const updateGoal = adapter.updateGoal;
export const deleteGoal = adapter.deleteGoal;

export const getReviews = adapter.getReviews;
export const getReview = adapter.getReview;
export const saveReview = adapter.saveReview;
export const deleteReview = adapter.deleteReview;
export const getExperiments = adapter.getExperiments;
export const getExperiment = adapter.getExperiment;
export const declareExperiment = adapter.declareExperiment;
export const updateExperiment = adapter.updateExperiment;
export const closeExperiment = adapter.closeExperiment;
export const deleteExperiment = adapter.deleteExperiment;
export const getCommitments = adapter.getCommitments;
export const getCommitment = adapter.getCommitment;
export const createCommitment = adapter.createCommitment;
export const updateCommitment = adapter.updateCommitment;
export const dropCommitment = adapter.dropCommitment;
export const deleteCommitment = adapter.deleteCommitment;
export const getInsights = adapter.getInsights;
export const saveInsight = adapter.saveInsight;
export const deleteInsight = adapter.deleteInsight;
export const getWellbeingChecks = adapter.getWellbeingChecks;
export const saveWellbeingCheck = adapter.saveWellbeingCheck;
export const deleteWellbeingCheck = adapter.deleteWellbeingCheck;
export const getVoiceNotes = adapter.getVoiceNotes;
export const getVoiceNote = adapter.getVoiceNote;
export const keepVoiceNote = adapter.keepVoiceNote;
export const updateVoiceNote = adapter.updateVoiceNote;
export const getReadingSessions = adapter.getReadingSessions;
export const upsertReadingSessionsByOrigin = adapter.upsertReadingSessionsByOrigin;

export const createActionRecord = adapter.createActionRecord;
export const updateActionRecord = adapter.updateActionRecord;
export const getActionRecord = adapter.getActionRecord;
export const getActionRecords = adapter.getActionRecords;

export const getLinks = adapter.getLinks;
export const createLink = adapter.createLink;
export const deleteLink = adapter.deleteLink;
export const deleteLinksFor = adapter.deleteLinksFor;

export const getCaptures = adapter.getCaptures;
export const getCapture = adapter.getCapture;
export const findCaptureByClientId = adapter.findCaptureByClientId;
export const findJournalEntryByClientId = adapter.findJournalEntryByClientId;
export const createCapture = adapter.createCapture;
export const createCaptureOnce = adapter.createCaptureOnce;
export const updateCapture = adapter.updateCapture;
export const deleteCapture = adapter.deleteCapture;

export const getMemoryEntries = adapter.getMemoryEntries;
export const createMemoryEntry = adapter.createMemoryEntry;
export const updateMemoryEntry = adapter.updateMemoryEntry;
export const deleteMemoryEntry = adapter.deleteMemoryEntry;

/** Full-text search over what you wrote and said (ADR 0087). */
export const search = adapter.search;

export const getJournalEntries = adapter.getJournalEntries;
export const getJournalEntry = adapter.getJournalEntry;
export const createJournalEntry = adapter.createJournalEntry;
export const updateJournalEntry = adapter.updateJournalEntry;
export const deleteJournalEntry = adapter.deleteJournalEntry;

export const getEvents = adapter.getEvents;
export const recordEvent = adapter.recordEvent;

export const getDailyLog = adapter.getDailyLog;
export const updateDailyLog = adapter.updateDailyLog;
export const getDailyLogs = adapter.getDailyLogs;
export const getLoggedDays = adapter.getLoggedDays;
export const logHabitValue = adapter.logHabitValue;
export const clearHabitValue = adapter.clearHabitValue;
export const setHabitSkip = adapter.setHabitSkip;
export const setDayMood = adapter.setDayMood;
export const setDayEnergy = adapter.setDayEnergy;
export const setDayTime = adapter.setDayTime;
export const declareNoTime = adapter.declareNoTime;
export const clearDayTime = adapter.clearDayTime;
export const createMeal = adapter.createMeal;
export const getMeal = adapter.getMeal;
export const updateMeal = adapter.updateMeal;
export const deleteMeal = adapter.deleteMeal;
export const createMeasurement = adapter.createMeasurement;
export const getMeasurement = adapter.getMeasurement;
export const deleteMeasurement = adapter.deleteMeasurement;

export const getAccounts = adapter.getAccounts;
export const getAccount = adapter.getAccount;
export const createAccount = adapter.createAccount;
export const updateAccount = adapter.updateAccount;
export const setSyncedAccountArchivedOn = adapter.setSyncedAccountArchivedOn;
export const deleteAccount = adapter.deleteAccount;

export const getObservations = adapter.getObservations;
export const recordObservation = adapter.recordObservation;
export const upsertSyncedBalance = adapter.upsertSyncedBalance;
export const updateObservation =adapter.updateObservation;
export const deleteObservation = adapter.deleteObservation;

export const getTrades = adapter.getTrades;
export const createTrade = adapter.createTrade;
export const updateTrade = adapter.updateTrade;
export const deleteTrade = adapter.deleteTrade;
export const upsertTradeByOrigin = adapter.upsertTradeByOrigin;
export const replaceSyncedTrades = adapter.replaceSyncedTrades;

export const getPrices = adapter.getPrices;
export const recordPrice = adapter.recordPrice;
export const updatePrice = adapter.updatePrice;
export const deletePrice = adapter.deletePrice;
export const upsertSyncedPrice = adapter.upsertSyncedPrice;

export const getFinanceCategory = adapter.getFinanceCategory;
export const createFinanceCategory = adapter.createFinanceCategory;
export const updateFinanceCategory = adapter.updateFinanceCategory;
export const deleteFinanceCategory = adapter.deleteFinanceCategory;

export const getTransactions = adapter.getTransactions;
export const getTransaction = adapter.getTransaction;
export const createTransaction = adapter.createTransaction;
export const updateTransaction = adapter.updateTransaction;
export const deleteTransaction = adapter.deleteTransaction;
export const upsertTransactionByOrigin = adapter.upsertTransactionByOrigin;

export const getSnapshots = adapter.getSnapshots;
export const recordSnapshot = adapter.recordSnapshot;

export const getSyncStates = adapter.getSyncStates;
export const updateSyncState = adapter.updateSyncState;

/** The run log (ADR 0063): written by the scheduler, read by the run log page. */
export const getRuns = adapter.getRuns;
export const recordRun = adapter.recordRun;
export const removeRunsBefore = adapter.removeRunsBefore;

/**
 * Removes the seed's demo finance rows from the data file, after a backup
 * (#112). Run by hand with `npm run data:remove-demo-finance`, never by the
 * app.
 */
export const removeDemoFinance = adapter.removeDemoFinance;

/** Whether the seed's demo finance rows are still in the data file. */
export const hasDemoFinance = adapter.hasDemoFinance;

/**
 * Copies the data file aside before a change run by hand that is made of
 * many writes -- the statement and ledger imports -- and says where.
 */
export const backupData = adapter.backupData;

/**
 * The nightly backup (#288): copies the data and the finance folder to a
 * named folder in a destination; lists and removes the folders it made.
 */
export const backupTo = adapter.backupTo;
export const listBackups = adapter.listBackups;
export const removeBackups = adapter.removeBackups;

/** Throws the working data away and starts again from the seed. */
export const resetToSeed = adapter.reset;

/** Moves the data out of the repository to a directory of its own (ADR 0085). */
export const moveData = adapter.moveData;

/** Moves the data between the JSON file and SQLite (ADR 0086). */
export const convertStorage = adapter.convertStorage;

/** Where the active adapter's data lives, safe to print. */
export const describeStorage = adapter.describeStorage;

/* -------------------------------------------------------------------------
 * Graph traversals
 *
 * Relations live in links, which is one place to look but a join to read.
 * These helpers exist so a component never writes that join itself: it asks
 * for the tasks of a person, not for links with rel "involves".
 * ---------------------------------------------------------------------- */

/**
 * Everything a reference points at through a relation.
 *
 * @param {string} from reference
 * @param {string} rel one of LINK_RELS
 * @returns {Promise<string[]>} references
 */
export async function getRelated(from, rel) {
  return (await getLinks({ from, rel })).map((link) => link.to);
}

/**
 * Every if-then commitment with the goal it protects (ADR 0090), read
 * through its `protects` link: the one way a screen or the coach pairs them.
 * A commitment whose goal is gone is left out.
 *
 * @returns {Promise<{ commitment: import('./domain/types.js').Commitment, goalId: string }[]>}
 */
export async function getCommitmentsWithGoals() {
  const [commitments, links] = await Promise.all([getCommitments(), getLinks({ rel: 'protects' })]);
  const goalOf = new Map(links.map((link) => [link.from, link.to]));
  return commitments.flatMap((commitment) => {
    const goalId = goalOf.get(commitment.id);
    return goalId === undefined ? [] : [{ commitment, goalId }];
  });
}

/**
 * Every experiment with the habits it is measured by (ADR 0098), read
 * through its `measured_by` links: what makes an experiment a challenge.
 * Oldest first, as `getExperiments` gives them; an experiment with no habit
 * has an empty list.
 *
 * @returns {Promise<{ experiment: import('./domain/types.js').Experiment, habitIds: string[] }[]>}
 */
export async function getExperimentsWithHabits() {
  const [experiments, links] = await Promise.all([getExperiments(), getLinks({ rel: 'measured_by' })]);
  return experiments.map((experiment) => ({
    experiment,
    habitIds: links.filter((link) => link.from === experiment.id).map((link) => link.to),
  }));
}

/**
 * Everything that points at a reference through a relation. The other
 * direction, which is the one a grouping view usually needs.
 *
 * @param {string} to reference
 * @param {string} rel one of LINK_RELS
 * @returns {Promise<string[]>} references
 */
export async function getReferrers(to, rel) {
  return (await getLinks({ to, rel })).map((link) => link.from);
}

/**
 * Everything net worth is computed from, in the one shape the finance
 * derivations take (lib/domain/derive/finance.js), so a new input reaches
 * every screen that values an account without each one assembling it.
 *
 * @returns {Promise<import('./domain/derive/finance.js').FinanceInputs>}
 */
export async function getFinanceInputs() {
  const [accounts, observations, trades, prices, transactions, profile, refundLinks] = await Promise.all([
    getAccounts(),
    getObservations({}),
    getTrades(),
    getPrices(),
    getTransactions(),
    getProfile(),
    getLinks({ rel: 'refund_of' }),
  ]);
  return { accounts, observations, trades, prices, transactions, trackedSince: profile.financeTrackedSince, refundLinks };
}

/**
 * Every refund paired with its purchase (ADR 0055), read over all the
 * movements: a reading of a few weeks still counts a refund in the week
 * where its purchase counts, though the purchase is months older.
 *
 * @returns {Promise<import('./domain/derive/refunds.js').RefundPairs>}
 */
export async function getRefundPairs() {
  const [transactions, links] = await Promise.all([getTransactions(), getLinks({ rel: 'refund_of' })]);
  return refundPairs(transactions, links);
}

/**
 * Pairs a refund with the purchase it gives money back for (ADR 0055): one
 * `refund_of` link, the refund to the purchase. The adapter refuses a pair
 * the rule refuses (refundRefusal) and a refund already paired with another
 * purchase; the same pair twice is one link.
 *
 * @param {string} refundId a transaction, money in
 * @param {string} purchaseId a transaction, money out
 * @returns {Promise<import('./domain/types.js').Link>}
 */
export async function pairRefund(refundId, purchaseId) {
  return createLink({ from: refundId, to: purchaseId, rel: 'refund_of' });
}

/**
 * Unpairs a refund from its purchase (ADR 0055): its `refund_of` link goes,
 * and both movements count and list on their own again. Nothing to unpair
 * is not an error.
 *
 * @param {string} refundId
 * @returns {Promise<void>}
 */
export async function unpairRefund(refundId) {
  // ponytail: a read, then a write per link (ADR 0011) -- a refund has at
  // most one, and an unpair racing a delete of the refund finds the link
  // gone; the panel runs one action at a time.
  for (const link of await getLinks({ from: refundId, rel: 'refund_of' })) {
    await deleteLink(link.id);
  }
}

/**
 * The tasks owed to a person. The CRM groups by this on every render, which
 * is why it is a named operation rather than a join a component improvises.
 *
 * @param {string} personId
 * @returns {Promise<import('./domain/types.js').Task[]>}
 */
export async function getTasksForPerson(personId) {
  const taskIds = new Set(await getReferrers(personId, 'involves'));
  return (await getTasks()).filter((task) => taskIds.has(task.id));
}

/**
 * The person a task is owed to, or null. The inverse of the above.
 *
 * @param {string} taskId
 * @returns {Promise<import('./domain/types.js').Person | null>}
 */
export async function getPersonForTask(taskId) {
  const [personId] = await getRelated(taskId, 'involves');
  return personId === undefined ? null : getPerson(personId);
}

/**
 * Says who a task is owed to: one `involves` link to that person, replacing
 * any before it, or none when `personId` is null. Only the link changes --
 * never the task -- so choosing a person does not lock the capture it came
 * from (ADR 0013). The person is checked before anything is removed, so a
 * refused change leaves the old link in place.
 *
 * @param {string} taskId
 * @param {string | null} personId
 * @returns {Promise<void>}
 */
export async function setTaskPerson(taskId, personId) {
  if (personId !== null && (refType(personId) !== 'person' || (await getPerson(personId)) === null)) {
    throw new Error('no person with id ' + JSON.stringify(personId));
  }
  const current = await getLinks({ from: taskId, rel: 'involves' });
  if (current.length === (personId === null ? 0 : 1) && current.every((link) => link.to === personId)) {
    return;
  }
  // ponytail: several writes above the adapter (ADR 0011) -- two changes
  // racing could leave the task involving two people. The panel lets one
  // person change run at a time; move this into one adapter update if a
  // second writer ever appears.
  for (const link of current) {
    await deleteLink(link.id);
  }
  if (personId !== null) {
    await createLink({ from: taskId, to: personId, rel: 'involves' });
  }
}

/**
 * Completes a task: `completedAt` set, and a `task.completed` event -- the
 * weekly review is made of these. Completing never deletes (docs/domain.md).
 * Refused for a task already completed, so the timeline hears it once.
 *
 * @param {string} id
 * @returns {Promise<import('./domain/types.js').Task>}
 */
export async function completeTask(id) {
  // ponytail: check-then-act above the adapter (ADR 0011) -- two Completes
  // racing could both pass the check and record the event twice. The panel
  // disables its buttons while one is in flight; move the check into the
  // adapter's serialised update if a second writer ever appears.
  const task = await getTask(id);
  if (task === null) throw new Error('no task with id ' + id);
  if (task.completedAt !== null) throw new Error('this task is already completed');

  const completed = await updateTask(id, { completedAt: new Date().toISOString() });
  await recordEvent({ type: 'task.completed', subject: id, source: 'user' });
  return completed;
}

/**
 * Puts a completed task back on the board. A correction, not something that
 * happened to you, so it writes no event -- the timeline keeps the
 * completion it already heard about.
 *
 * @param {string} id
 * @returns {Promise<import('./domain/types.js').Task>}
 */
export async function reopenTask(id) {
  const task = await getTask(id);
  if (task === null) throw new Error('no task with id ' + id);
  if (task.completedAt === null) throw new Error('this task is not completed');
  return updateTask(id, { completedAt: null });
}

/**
 * Closes a goal as kept: `done` set, and one `goal.completed` event for the
 * timeline. Refused for a goal already done, so it is heard once.
 *
 * @param {string} id
 * @returns {Promise<import('./domain/types.js').Goal>}
 */
export async function completeGoal(id) {
  // ponytail: check-then-act above the adapter (ADR 0011), as completeTask --
  // two Dones racing could both record the event. The panel disables its
  // buttons while one is in flight; move the check into the adapter's
  // serialised update if a second writer ever appears.
  const goal = await getGoal(id);
  if (goal === null) throw new Error('no goal with id ' + id);
  if (goal.done) throw new Error('this goal is already done');

  const completed = await updateGoal(id, { done: true });
  await recordEvent({ type: 'goal.completed', subject: id, source: 'user' });
  return completed;
}

/**
 * Puts a done goal back. A correction, not something that happened to you,
 * so it writes no event -- as reopenTask.
 *
 * @param {string} id
 * @returns {Promise<import('./domain/types.js').Goal>}
 */
export async function reopenGoal(id) {
  const goal = await getGoal(id);
  if (goal === null) throw new Error('no goal with id ' + id);
  if (!goal.done) throw new Error('this goal is not done');
  return updateGoal(id, { done: false });
}

/**
 * The capture that produced a record, or null when nothing did (the record
 * was made by hand, or by a sync). A capture points at what it produced
 * with `about`; memory entries use `about` too, so only a capture counts.
 *
 * @param {string} recordId
 * @returns {Promise<import('./domain/types.js').Capture | null>}
 */
export async function getProducingCapture(recordId) {
  const captureId = (await getReferrers(recordId, 'about')).find((ref) => refType(ref) === 'capture');
  return captureId === undefined ? null : getCapture(captureId);
}

/**
 * The tasks that serve a goal, directly.
 *
 * @param {string} goalId
 * @returns {Promise<import('./domain/types.js').Task[]>}
 */
export async function getTasksForGoal(goalId) {
  const taskIds = new Set(await getReferrers(goalId, 'belongs_to'));
  return (await getTasks()).filter((task) => taskIds.has(task.id));
}

/**
 * What a memory was extracted from. A memory that cannot answer this should
 * not have been written: see createMemoryEntry.
 *
 * @param {string} memoryId
 * @returns {Promise<string | null>} reference to the origin
 */
export async function getMemoryOrigin(memoryId) {
  const [origin] = await getRelated(memoryId, 'derived_from');
  return origin ?? null;
}

/**
 * One memory, or null.
 *
 * @param {string} id
 * @returns {Promise<import('./domain/types.js').MemoryEntry | null>}
 */
export async function getMemoryEntry(id) {
  return (await getMemoryEntries()).find((entry) => entry.id === id) ?? null;
}

/**
 * The memories drawn from a record -- a journal entry, a capture -- in the
 * order they were kept: those with a `derived_from` link to it.
 *
 * @param {string} recordId
 * @returns {Promise<import('./domain/types.js').MemoryEntry[]>}
 */
export async function getMemoriesDrawnFrom(recordId) {
  const memoryIds = new Set(await getReferrers(recordId, 'derived_from'));
  return (await getMemoryEntries())
    .filter((entry) => memoryIds.has(entry.id))
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
}

/**
 * @typedef {import('./domain/types.js').JournalEntry & { memories: import('./domain/types.js').MemoryEntry[] }} JournalDayEntry
 *   an entry with what was remembered from it (ADR 0027)
 */

/**
 * One day of the journal, as the Journal screen shows it: its entries in
 * the order they were written, each with the memories drawn from it.
 * Several a day stay separate (docs/domain.md).
 *
 * @param {string} dayKey
 * @returns {Promise<JournalDayEntry[]>}
 */
export async function getJournalDay(dayKey) {
  const entries = await getJournalEntries(dayKey, dayKey);
  return Promise.all(entries.map(async (entry) => ({ ...entry, memories: await getMemoriesDrawnFrom(entry.id) })));
}

/**
 * Accepts a proposal from "What's worth remembering?" as a memory of the
 * entry it read (ADR 0027): your type and wording, confidence 1, valid from
 * the entry's day, derived from that entry alone -- refused if the entry is
 * gone or changed since the `updatedAt` it was read with -- and one
 * `memory.saved` event for
 * the timeline.
 *
 * @param {string} entryId
 * @param {import('./adapters/contract.js').AcceptedProposal} proposal
 * @returns {Promise<import('./domain/types.js').MemoryEntry>}
 */
export async function acceptJournalProposal(entryId, proposal) {
  const memory = await adapter.createMemoryFromJournalEntry(entryId, proposal);
  await recordEvent({ type: 'memory.saved', subject: memory.id, source: 'journal' });
  return memory;
}

/**
 * Writes a journal entry on a day, and one `journal.written` event for the
 * timeline -- when you wrote, which need not be the day it is about. The
 * adapter refuses a day after today.
 *
 * @param {{ date: string, text: string }} input
 * @returns {Promise<import('./domain/types.js').JournalEntry>}
 */
export async function writeJournalEntry({ date, text }) {
  return (await writeJournalEntryOnce({ date, text })).entry;
}

/**
 * The same write for a client that may send twice (ticket #230): `saidAt`
 * dates the entry, and a repeated `clientId` writes nothing -- no event
 * either -- and returns the entry already there.
 *
 * @param {{ date?: string, text: string, saidAt?: string, clientId?: string }} input
 * @returns {Promise<{ entry: import('./domain/types.js').JournalEntry, created: boolean }>}
 */
export async function writeJournalEntryOnce(input) {
  const written = await adapter.createJournalEntryOnce({ ...input, source: 'user' });
  if (written.created) {
    await recordEvent({ type: 'journal.written', subject: written.entry.id, source: 'user' });
  }
  return written;
}

/**
 * Files a capture as a task: the task and the `about` link back from the
 * capture. Shared by the capture route and Refile, so a sentence filed
 * either way lands the same; both follow it with `linkPersonNamedIn`.
 *
 * A sentence that names a day ahead ("tomorrow", "on Saturday") files a
 * task promised for that day (ADR 0073): band `today`, chosen for it.
 *
 * @param {import('./domain/types.js').Capture} capture
 * @param {string} title
 * @param {string | null} [day] the day it was said for, when one ahead was named
 * @returns {Promise<import('./domain/types.js').Task>}
 */
export async function fileCaptureAsTask(capture, title, day = null) {
  const task = await createTask({ title, source: 'capture', ...(day === null ? {} : { band: 'today', bandSetOn: day }) });
  await createLink({ from: capture.id, to: task.id, rel: 'about' });
  return task;
}

/**
 * Files a capture as a meal: the meal and the `about` link back from the
 * capture. Shared by the capture route and Refile, so a sentence filed
 * either way lands the same (ADR 0019):
 *
 * - named by the model's title, else by the sentence;
 * - on the day the model placed it, else the day it was said;
 * - at the time the sentence gave, else the moment it was said when that is
 *   the same day, else unknown -- a meal moved to another day never gets an
 *   invented time;
 * - with whatever numbers the model estimated, `estimated` when there are
 *   any; with none, by name only -- never zero, never invented.
 *
 * @param {import('./domain/types.js').Capture} capture
 * @param {Partial<import('./classify.js').MealFields>} [extracted] what the
 *   classifier extracted for `nutrition`, already checked there
 * @returns {Promise<import('./domain/types.js').Meal>}
 */
export async function fileCaptureAsMeal(capture, extracted = {}) {
  const said = new Date(capture.saidAt);
  const saidOn = toDayKey(said);
  const date = extracted.date ?? saidOn;
  const numbers = {
    calories: extracted.calories ?? null,
    protein: extracted.protein ?? null,
    carbs: extracted.carbs ?? null,
    fat: extracted.fat ?? null,
  };
  const meal = await createMeal({
    ...numbers,
    name: extracted.title ?? capture.text,
    date,
    time: extracted.time ?? (date === saidOn ? formatTimeInZone(said) : null),
    estimated: Object.values(numbers).some((value) => value !== null),
  });
  await createLink({ from: capture.id, to: meal.id, rel: 'about' });
  return meal;
}

/**
 * Files a capture as a weight, when the classifier read one: the measurement
 * and the `about` link back from the capture. Shared by the capture route
 * and Refile (ADR 0020). On the day it was taken, else the day it was said;
 * `recordedAt` is the moment it was said when that is the same day, else
 * unknown -- like a meal's time, never invented.
 *
 * @param {import('./domain/types.js').Capture} capture
 * @param {Partial<import('./classify.js').WeightFields>} [extracted] already
 *   checked by the classifier
 * @returns {Promise<import('./domain/types.js').Measurement | null>} null when
 *   the sentence named no weight to believe
 */
export async function fileCaptureAsWeight(capture, extracted = {}) {
  if (extracted.weight === null || extracted.weight === undefined) return null;
  const saidOn = toDayKey(new Date(capture.saidAt));
  const date = extracted.date ?? saidOn;
  const weight = await createMeasurement({
    date,
    metric: 'weight',
    value: extracted.weight,
    recordedAt: date === saidOn ? capture.saidAt : null,
  });
  await createLink({ from: capture.id, to: weight.id, rel: 'about' });
  return weight;
}

/**
 * Files a capture as a transaction, when its sentence names an amount
 * (ADR 0026): the transaction and the `about` link back from the capture.
 * Shared by the capture route and Refile, so a sentence filed either way
 * lands the same:
 *
 * - on the account you picked for it, when you did (ADR 0100); else on the
 *   account the sentence names, when it is one of yours -- open and
 *   valued by balance -- else on the default account; never on an account
 *   it would have to invent (ADR 0018's posture);
 * - spending, unless the sentence was read as income or a refund;
 * - in the category the model chose among yours, else uncategorised;
 * - named by the model's label, else by the sentence;
 * - on the day it moved, else the day it was said.
 *
 * Never a transfer. With no amount, or no account and no default, nothing
 * is filed: the capture stays a capture and a memory.
 *
 * @param {import('./domain/types.js').Capture} capture
 * @param {Partial<import('./classify.js').FinanceFields> & { title?: string, accountId?: string }} [extracted]
 *   what the classifier read for `finance`, already checked there
 * @returns {Promise<import('./domain/types.js').Transaction | null>}
 */
export async function fileCaptureAsTransaction(capture, extracted = {}) {
  if (extracted.amount === null || extracted.amount === undefined) return null;
  const accountId = extracted.accountId ?? (await accountForMovement(extracted.account, capture.text));
  if (accountId === null) return null;

  const transaction = await createTransaction({
    date: extracted.date ?? toDayKey(new Date(capture.saidAt)),
    amount: extracted.direction === 'in' ? extracted.amount : -extracted.amount,
    accountId,
    categoryId: extracted.categoryId ?? null,
    description: extracted.title ?? capture.text,
    source: 'capture',
  });
  await createLink({ from: capture.id, to: transaction.id, rel: 'about' });
  return transaction;
}

/**
 * The account a movement you mentioned lands on (ADR 0026): the one named,
 * when it is one of yours -- open and valued by balance -- else the default
 * account; never one it would have to invent (ADR 0018's posture). The one
 * rule for a finance capture and the `expense.record` action alike.
 *
 * @param {string | null | undefined} named the account name read from what
 *   was said, or null when it was read as naming none; `undefined` when
 *   nothing was read, and only then is `text` scanned for a name -- the
 *   model's reading wins when there was one (as a weight, ADR 0020)
 * @param {string} [text] the sentence, for a capture read with no model
 * @returns {Promise<string | null>} the account's id, or null when there is
 *   no account to file on
 */
export async function accountForMovement(named, text) {
  const [accounts, profile] = await Promise.all([getAccounts(), getProfile()]);
  const movable = accounts.filter(isMovableAccount);
  const account =
    named === undefined
      ? text === undefined ? undefined : accountNamedIn(text, movable)
      : movable.find((row) => row.name.trim().toLowerCase() === named?.trim().toLowerCase());
  return account?.id ?? profile.defaultAccountId;
}

/** Why money read off a sentence is not filed: nothing says which account. */
export const NO_ACCOUNT_TO_FILE_ON = 'no account to file it on: pick one for it on Home, or choose a default account';

/**
 * Whether an account you picked for a movement can take one: open and valued
 * by balance (`isMovableAccount`), as the ones a sentence may name.
 *
 * @param {string} accountId
 * @returns {Promise<boolean>}
 */
export async function takesMovements(accountId) {
  return (await getAccounts()).some((account) => account.id === accountId && isMovableAccount(account));
}

/**
 * The one account a sentence names by name, as whole words, for a capture
 * read with no model -- "Cash" is not in "cashback". Two named, or none, is
 * no answer.
 *
 * @param {string} text
 * @param {import('./domain/types.js').FinanceAccount[]} accounts
 * @returns {import('./domain/types.js').FinanceAccount | undefined}
 */
function accountNamedIn(text, accounts) {
  const named = accounts.filter((account) => {
    const name = account.name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return name !== '' && new RegExp('(?<![\\p{L}\\p{N}])' + name + '(?![\\p{L}\\p{N}])', 'iu').test(text);
  });
  return named.length === 1 ? named[0] : undefined;
}

/**
 * What the classifier is told about your finances (ADR 0026): the
 * categories a movement may be filed on, open ones only, a subcategory
 * named with its parent.
 *
 * @returns {Promise<import('./classify.js').ClassifyContext>}
 */
export async function getClassifyContext() {
  const { financeCategories } = await getProfile();
  const open = financeCategories.filter((category) => !category.archived);
  return {
    categories: open.map((category) => {
      const parent = open.find((row) => row.id === category.parentId);
      return { id: category.id, name: parent === undefined ? category.name : parent.name + ' / ' + category.name };
    }),
  };
}

/**
 * Links a record a capture produced to the person its sentence names, if it
 * names exactly one (`personNamedIn`). Never creates a person -- only the
 * user does (ADR 0018). Every capture path that links a person goes through
 * here, so none of them can link the same sentence differently.
 *
 * @param {string} recordId the task or appointment the capture produced
 * @param {string} text the capture's sentence
 * @returns {Promise<void>}
 */
export async function linkPersonNamedIn(recordId, text) {
  const person = personNamedIn(text, await getPeople());
  if (person !== null) {
    await createLink({ from: recordId, to: person.id, rel: 'involves' });
  }
}

/** @typedef {import('./domain/types.js').Task | import('./domain/types.js').Goal | import('./domain/types.js').Appointment | import('./domain/types.js').Meal | import('./domain/types.js').Measurement | import('./domain/types.js').Transaction} ProducedRecord */

/**
 * How each kind of record a capture may produce is read and deleted, by the
 * type its id carries.
 *
 * @type {Readonly<Record<string, { get: (id: string) => Promise<ProducedRecord | null>, remove: (id: string) => Promise<void> }>>}
 */
const PRODUCED = Object.freeze({
  task: { get: getTask, remove: deleteTask },
  goal: { get: getGoal, remove: deleteGoal },
  appointment: { get: getAppointment, remove: deleteAppointment },
  meal: { get: getMeal, remove: deleteMeal },
  measurement: { get: getMeasurement, remove: deleteMeasurement },
  transaction: { get: getTransaction, remove: deleteTransaction },
});

/** The type of record each destination files; one absent files none. */
const PRODUCED_TYPE = Object.freeze(
  /** @type {Record<string, string>} */ ({
    ...Object.fromEntries(TASK_DESTINATIONS.map((destination) => [destination, 'task'])),
    goals: 'goal',
    appointment: 'appointment',
    nutrition: 'meal',
    health: 'measurement',
    finance: 'transaction',
  })
);

/**
 * Every record a capture produced that still exists, in the order they were
 * filed: one, or more when its sentence named several things (ADR 0101).
 * Shared by the capture log's read (#20) and its corrective actions
 * (#21, #22, #23), so "what did this capture produce" has one answer.
 *
 * @param {import('./domain/types.js').Capture} capture
 * @returns {Promise<ProducedRecord[]>}
 */
export async function getCaptureProducedRecords(capture) {
  const ids = await getRelated(capture.id, 'about');
  const records = await Promise.all(ids.map((id) => PRODUCED[String(refType(id))]?.get(id) ?? null));
  return records.flatMap((record) => (record === null ? [] : [record]));
}

/**
 * The one record a capture's destination names -- the first thing it said --
 * or null when it files none or that record is gone.
 *
 * @param {import('./domain/types.js').Capture} capture
 * @returns {Promise<ProducedRecord | null>}
 */
export async function getCaptureProducedRecord(capture) {
  const type = PRODUCED_TYPE[capture.destination];
  return (await getCaptureProducedRecords(capture)).find((record) => refType(record.id) === type) ?? null;
}

/**
 * Whether a task, goal, appointment or meal a capture produced has been
 * touched since creation -- by an edit, or by being finished. A task and a
 * goal spell "finished" differently (`completedAt` vs `done`), and an
 * appointment or a meal has no "finished" state at all, so this checks whichever field the record
 * actually has rather than assuming one shape. Undo and Refile (#22, #23)
 * refuse to act once this is true: the user's own work on the record
 * outranks a correction made from the capture log (ADR-0013).
 *
 * @param {import('./domain/types.js').Task | import('./domain/types.js').Goal | import('./domain/types.js').Appointment | import('./domain/types.js').Meal | import('./domain/types.js').Measurement | import('./domain/types.js').Transaction} record
 * @returns {boolean}
 */
export function isCaptureRecordLocked(record) {
  if (record.updatedAt !== record.createdAt) return true;
  if ('completedAt' in record) return record.completedAt !== null;
  if ('done' in record) return record.done === true;
  return false;
}

/**
 * Deletes every record a capture produced, along with every link to or from
 * them -- the `about` from the capture, an `involves` to a person. Shared by
 * Delete, Undo and Refile (#21-#23): all three start by retracting whatever
 * the capture currently produced; only Refile goes on to file a new one.
 *
 * @param {import('./domain/types.js').Capture} capture
 * @returns {Promise<void>}
 */
async function retractProducedRecords(capture) {
  for (const record of await getCaptureProducedRecords(capture)) await PRODUCED[String(refType(record.id))].remove(record.id);
}

/**
 * Removes a capture entirely: the sentence, its memory entry, the record it
 * produced (if any), and every link between them. The one correction with
 * no way back (ADR-0013) -- the confirmation step lives in the UI, not here.
 *
 * @param {string} id
 * @returns {Promise<void>}
 */
export async function deleteCaptureCascade(id) {
  const capture = await getCapture(id);
  if (capture === null) throw new Error('no capture with id ' + id);

  await retractProducedRecords(capture);

  const memoryIds = await getReferrers(capture.id, 'derived_from');
  for (const memoryId of memoryIds) {
    await deleteMemoryEntry(memoryId);
  }

  await deleteCapture(capture.id);
  await recordEvent({
    type: 'capture.deleted',
    subject: capture.id,
    source: 'user',
    payload: { text: capture.text, destination: capture.destination },
  });
}

/**
 * Reverses only the record a capture produced -- a wrongly-filed task or
 * goal disappears, but the capture and its memory entry stay, because the
 * fact you said it remains true. Refused once the produced record has been
 * touched since creation: a correction from the log must never quietly
 * erase work the user has already done on it (ADR-0013).
 *
 * @param {string} id
 * @returns {Promise<void>}
 */
export async function undoCaptureFiling(id) {
  const capture = await getCapture(id);
  if (capture === null) throw new Error('no capture with id ' + id);

  const records = await getCaptureProducedRecords(capture);
  if (records.length === 0) throw new Error('this capture has no produced record to undo');
  if (records.some(isCaptureRecordLocked)) {
    throw new Error(
      'the produced record has been touched since it was created and can no longer be undone'
    );
  }

  await retractProducedRecords(capture);
  await recordEvent({ type: 'capture.undone', subject: capture.id, source: 'user' });
}

/**
 * Corrects a capture's destination: retracts whatever it currently produced
 * (same as Undo), then, if the new destination is one that gets a real
 * record, creates it the same way an original capture would. `route` is
 * left untouched -- it describes how the *original* destination was
 * decided, and a correction does not rewrite history (ADR-0013).
 *
 * Refiling to the capture's current destination is refused only while that
 * destination still has a produced record: a true no-op refile buys
 * nothing. Once Undo has retracted it -- or the destination never produced
 * one -- "refiling back" is really just recreating what's missing, and
 * refusing it unconditionally would make Delete-then-recapture the only
 * way home. Discovered as a real dead end while reviewing #22, before #23
 * (this function) was implemented.
 *
 * Destination is validated before anything is retracted: a bad value must
 * fail before the old record is gone, not after.
 *
 * @param {string} id
 * @param {string} destination one of DESTINATIONS
 * @param {(capture: import('./domain/types.js').Capture, destination: 'nutrition' | 'health' | 'finance') => Promise<Parameters<typeof fileCaptureAsMeal>[1] & Parameters<typeof fileCaptureAsWeight>[1] & Parameters<typeof fileCaptureAsTransaction>[1]>} [extract]
 *   asked to read the sentence again when refiling into `nutrition` (the
 *   meal's estimate), `health` (a weight) or `finance` (an amount), only
 *   once the refile is known to go ahead; without it, a meal is filed by
 *   name and no weight or transaction is filed
 * @returns {Promise<string | null>} the new produced record's id, or null
 */
export async function refileCapture(id, destination, extract) {
  if (!DESTINATIONS.includes(destination)) {
    throw new Error('destination must be one of ' + DESTINATIONS.join(', ') + ', received ' + JSON.stringify(destination));
  }

  const capture = await getCapture(id);
  if (capture === null) throw new Error('no capture with id ' + id);

  const records = await getCaptureProducedRecords(capture);
  if (destination === capture.destination && records.length > 0) {
    throw new Error('this capture is already filed at ' + destination);
  }
  if (records.some(isCaptureRecordLocked)) {
    throw new Error(
      'the produced record has been touched since it was created and can no longer be refiled'
    );
  }

  await retractProducedRecords(capture);
  await updateCapture(capture.id, { destination });

  let recordId = null;
  if (TASK_DESTINATIONS.includes(destination)) {
    const task = await fileCaptureAsTask(capture, capture.text);
    recordId = task.id;
    await linkPersonNamedIn(task.id, capture.text);
  } else if (destination === 'goals') {
    const goal = await createGoal({ name: capture.text, source: 'capture' });
    recordId = goal.id;
    await createLink({ from: capture.id, to: goal.id, rel: 'about' });
  } else if (destination === 'nutrition') {
    recordId = (await fileCaptureAsMeal(capture, await extract?.(capture, destination))).id;
  } else if (destination === 'health') {
    recordId = (await fileCaptureAsWeight(capture, await extract?.(capture, destination)))?.id ?? null;
  } else if (destination === 'finance') {
    recordId = (await fileCaptureAsTransaction(capture, await extract?.(capture, destination)))?.id ?? null;
  }

  await recordEvent({
    type: 'capture.refiled',
    subject: capture.id,
    source: 'user',
    payload: { from: capture.destination, to: destination },
  });
  return recordId;
}
