/**
 * Filing a capture, one action per destination that gets a record (ADR
 * 0037: "the capture route's hand-written filing becomes the first users of
 * the action registry; single-destination capture is a list with one
 * action"). Each wraps the store's own way of filing a capture -- the same
 * one Refile uses -- so a sentence filed from the bar, the Shortcut or
 * Telegram lands exactly as before: the record, the `about` link from the
 * capture, a person the sentence names.
 *
 * | Action | Files | Refused when |
 * | --- | --- | --- |
 * | `capture.task` | a task (`fileCaptureAsTask`), promised for a day ahead when one was named (ADR 0073), linked to the person named | -- |
 * | `capture.goal` | a goal | -- |
 * | `capture.appointment` | an appointment, its `appointment.created` event, the person named | no day or start time was read |
 * | `capture.meal` | a meal (`fileCaptureAsMeal`) | -- |
 * | `capture.weight` | a weight (`fileCaptureAsWeight`) | no weight was read |
 * | `capture.expense` | a transaction (`fileCaptureAsTransaction`) | no amount was read, or there is no account to file it on -- then it can still be proposed, and asks for one (ADR 0100) |
 *
 * A refusal writes nothing and the capture stays a capture and a memory, as
 * it did before (rule 2). Undo deletes the record and its links, refused
 * once it was touched since (ADR 0013, `isCaptureRecordLocked`) -- the same
 * rule as the capture log's Undo, which still works on what these file.
 *
 * None is offered to a model: a model reads the sentence, the classifier
 * checks what it read, and the capture files it.
 */

import { isDayKey, isTimeOfDay } from '../../domain/dates.js';
import { formatMoney } from '../../domain/format.js';
import {
  accountForMovement,
  createAppointment,
  createGoal,
  createLink,
  deleteAppointment,
  deleteGoal,
  deleteMeal,
  deleteMeasurement,
  deleteTask,
  deleteTransaction,
  fileCaptureAsMeal,
  fileCaptureAsTask,
  fileCaptureAsTransaction,
  fileCaptureAsWeight,
  getAppointment,
  getCapture,
  getGoal,
  getMeal,
  getMeasurement,
  getTask,
  getTransaction,
  isCaptureRecordLocked,
  linkPersonNamedIn,
  NO_ACCOUNT_TO_FILE_ON,
  recordEvent,
  takesMovements,
} from '../../store.js';
import { accepted, rejected } from '../params.js';

/**
 * The params every capture action takes: the capture, and what the
 * classifier read of it, already checked there. `part` marks one of several
 * things a sentence named (ADR 0101): its person is read from its own title.
 *
 * @typedef {{ captureId: string, fields: import('../../classify.js').Classification['fields'] & { accountId?: string, part?: boolean } }} CaptureParams
 */

/**
 * @param {unknown} raw
 * @returns {Promise<{ ok: true, capture: import('../../domain/types.js').Capture, fields: CaptureParams['fields'] } | { ok: false, error: string }>}
 */
async function captureOf(raw) {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, error: 'params must be { captureId, fields }, received ' + JSON.stringify(raw ?? null) };
  }
  const { captureId, fields = {} } = /** @type {{ captureId?: unknown, fields?: unknown }} */ (raw);
  if (typeof fields !== 'object' || fields === null || Array.isArray(fields)) {
    return { ok: false, error: 'fields must be an object, received ' + JSON.stringify(fields) };
  }
  const capture = typeof captureId === 'string' ? await getCapture(captureId) : null;
  if (capture === null) return { ok: false, error: 'captureId must be the id of a capture, received ' + JSON.stringify(captureId) };
  return { ok: true, capture, fields: /** @type {CaptureParams['fields']} */ (fields) };
}

/**
 * The capture a kept action names, which must still be there to file on.
 *
 * @param {CaptureParams} params
 */
async function requireCapture(params) {
  const capture = await getCapture(params.captureId);
  if (capture === null) throw new Error('no capture with id ' + params.captureId);
  return capture;
}

/**
 * One capture action: `check` refuses what cannot be filed, `file` writes
 * the record and returns it, `get` and `remove` read and delete it.
 *
 * @param {{
 *   name: string,
 *   description: string,
 *   checkProposal?: (capture: import('../../domain/types.js').Capture, fields: CaptureParams['fields']) => Promise<string | null> | string | null,
 *   needsAccount?: (capture: import('../../domain/types.js').Capture, fields: CaptureParams['fields']) => Promise<boolean>,
 *   check?: (capture: import('../../domain/types.js').Capture, fields: CaptureParams['fields']) => Promise<string | null> | string | null,
 *   file: (capture: import('../../domain/types.js').Capture, fields: CaptureParams['fields']) => Promise<{ id: string }>,
 *   get: (id: string) => Promise<any>,
 *   remove: (id: string) => Promise<void>,
 *   line: (capture: import('../../domain/types.js').Capture, fields: CaptureParams['fields']) => string,
 * }} spec
 * @returns {import('../registry.js').ActionDefinition}
 */
function captureAction({ name, description, check, checkProposal, needsAccount, file, get, remove, line }) {
  /**
   * @param {unknown} raw
   * @param {import('../registry.js').ActionContext} ctx
   * @param {typeof check} refuse
   */
  async function parseWith(raw, ctx, refuse) {
    const read = await captureOf(raw);
    if (!read.ok) return rejected(read.error);
    // The account picked when accepting (ADR 0100) wins over what was read.
    const fields = ctx.accountId === undefined ? read.fields : { ...read.fields, accountId: ctx.accountId };
    const refusal = (await refuse?.(read.capture, fields)) ?? null;
    return refusal === null ? accepted({ captureId: read.capture.id, fields }) : rejected(refusal);
  }

  return {
    name,
    risk: 'reversible',
    modelCallable: false,
    schema: {
      type: 'object',
      description,
      properties: {
        captureId: { type: 'string', minLength: 1 },
        fields: { type: 'object', description: 'What the classifier read of the sentence, already checked.' },
      },
      required: ['captureId'],
      additionalProperties: false,
    },

    parse: (raw, ctx) => parseWith(raw, ctx, check),

    ...(checkProposal === undefined ? {} : { parseProposal: (raw, ctx) => parseWith(raw, ctx, checkProposal) }),

    ...(needsAccount === undefined
      ? {}
      : {
          async needsAccount(raw) {
            const read = await captureOf(raw);
            return read.ok && needsAccount(read.capture, read.fields);
          },
        }),

    async run(params) {
      const { fields } = /** @type {CaptureParams} */ (params);
      const record = await file(await requireCapture(/** @type {CaptureParams} */ (params)), fields);
      return { recordRef: record.id, before: null };
    },

    async isLocked(record) {
      const written = await get(/** @type {string} */ (record.recordRef));
      return written === null || isCaptureRecordLocked(written);
    },

    async undo(record) {
      await remove(/** @type {string} */ (record.recordRef));
    },

    async line(params) {
      const { fields } = /** @type {CaptureParams} */ (params);
      const capture = await getCapture(/** @type {CaptureParams} */ (params).captureId);
      return line(/** @type {import('../../domain/types.js').Capture} */ (capture ?? { text: '' }), fields);
    },
  };
}

export const captureTask = captureAction({
  name: 'capture.task',
  description: 'File a capture as a task, promised for the day named when one ahead was.',
  check: (_capture, fields) => (fields.date === undefined || fields.date === null || isDayKey(fields.date) ? null : 'date must be a day key or null'),
  async file(capture, fields) {
    const task = await fileCaptureAsTask(capture, fields.title ?? capture.text, fields.date ?? null);
    await linkPersonNamedIn(task.id, fields.part === true ? fields.title ?? '' : capture.text);
    return task;
  },
  get: getTask,
  remove: deleteTask,
  line: (capture, fields) => 'Task: ' + (fields.title ?? capture.text),
});

export const captureGoal = captureAction({
  name: 'capture.goal',
  description: 'File a capture as a goal.',
  async file(capture, fields) {
    const goal = await createGoal({ name: fields.title ?? capture.text, source: 'capture' });
    await createLink({ from: capture.id, to: goal.id, rel: 'about' });
    return goal;
  },
  get: getGoal,
  remove: deleteGoal,
  line: (capture, fields) => 'Goal: ' + (fields.title ?? capture.text),
});

export const captureAppointment = captureAction({
  name: 'capture.appointment',
  description: 'File a capture as an appointment at the day and time it names.',
  check: (_capture, fields) =>
    isDayKey(fields.date) && isTimeOfDay(fields.startTime) ? null : 'an appointment needs the day and the time it starts',
  async file(capture, fields) {
    const appointment = await createAppointment({
      title: fields.title ?? capture.text,
      date: fields.date,
      startTime: fields.startTime,
      endTime: fields.endTime ?? null,
      source: 'capture',
    });
    await createLink({ from: capture.id, to: appointment.id, rel: 'about' });
    await recordEvent({ type: 'appointment.created', subject: appointment.id, source: 'capture' });
    await linkPersonNamedIn(appointment.id, capture.text);
    return appointment;
  },
  get: getAppointment,
  remove: deleteAppointment,
  line: (capture, fields) => 'Appointment: ' + (fields.title ?? capture.text) + ' on ' + fields.date + ' at ' + fields.startTime,
});

export const captureMeal = captureAction({
  name: 'capture.meal',
  description: 'File a capture as a meal, with what was estimated of it.',
  file: (capture, fields) => fileCaptureAsMeal(capture, fields),
  get: getMeal,
  remove: deleteMeal,
  line: (capture, fields) => 'Meal: ' + (fields.title ?? capture.text),
});

export const captureWeight = captureAction({
  name: 'capture.weight',
  description: 'File the weight a capture names.',
  check: (_capture, fields) => (typeof fields.weight === 'number' ? null : 'no weight was read in the sentence'),
  async file(capture, fields) {
    const weight = await fileCaptureAsWeight(capture, fields);
    if (weight === null) throw new Error('no weight was read in the sentence');
    return weight;
  },
  get: getMeasurement,
  remove: deleteMeasurement,
  line: (_capture, fields) => 'Weight: ' + fields.weight,
});

const NO_AMOUNT = 'no amount was read in the sentence';

export const captureExpense = captureAction({
  name: 'capture.expense',
  description: 'File the money a capture names as a transaction, on the account named or the default one.',
  async check(capture, fields) {
    if (typeof fields.amount !== 'number') return NO_AMOUNT;
    if (fields.accountId !== undefined) {
      return (await takesMovements(fields.accountId)) ? null : 'the account picked must be one of yours, open and valued by balance';
    }
    return (await accountForMovement(fields.account, capture.text)) === null ? NO_ACCOUNT_TO_FILE_ON : null;
  },
  checkProposal: (_capture, fields) => (typeof fields.amount === 'number' ? null : NO_AMOUNT),
  needsAccount: async (capture, fields) => (await accountForMovement(fields.account, capture.text)) === null,
  async file(capture, fields) {
    const transaction = await fileCaptureAsTransaction(capture, fields);
    if (transaction === null) throw new Error('no transaction could be filed from the sentence');
    return transaction;
  },
  get: getTransaction,
  remove: deleteTransaction,
  line: (capture, fields) =>
    (fields.direction === 'in' ? 'Received ' : 'Spent ') +
    formatMoney(/** @type {number} */ (fields.amount), { cents: true }) +
    ' — ' +
    (fields.title ?? capture.text),
});

/**
 * The capture action for each destination that files a record; `memory`
 * and `people` with no task are not here -- `people` files a task.
 *
 * @type {Readonly<Record<string, string>>}
 */
export const CAPTURE_ACTION_FOR = Object.freeze({
  goals: captureGoal.name,
  appointment: captureAppointment.name,
  nutrition: captureMeal.name,
  health: captureWeight.name,
  finance: captureExpense.name,
});
