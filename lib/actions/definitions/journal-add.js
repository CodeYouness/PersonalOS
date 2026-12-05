/**
 * `journal.add`: a journal entry on the day, word for word, through
 * `writeJournalEntry` (rule 7: the original is kept). Given `about`, an
 * appointment's id -- a check-in's answer to how it went -- the entry gets
 * an `about` link to it, so the appointment can say what was noted of it
 * and the day knows it was asked (`pastAppointments`). Undo deletes the entry
 * -- refused once it was corrected or a memory was drawn from it, since
 * deleting it would take that memory with it (ADR 0027).
 */

import {
  createLink,
  deleteJournalEntry,
  getAppointment,
  getJournalEntry,
  getMemoriesDrawnFrom,
  writeJournalEntry,
  writeJournalEntryOnce,
} from '../../store.js';
import { accepted, fieldsOf, isText, rejected } from '../params.js';

/** @type {import('../registry.js').ActionDefinition} */
export const journalAdd = {
  name: 'journal.add',
  risk: 'reversible',
  modelCallable: true,
  schema: {
    type: 'object',
    description: 'Add a journal entry for the day, in the words that were said.',
    properties: {
      text: { type: 'string', minLength: 1 },
      about: { type: 'string', description: "The id of the appointment the entry is about, when it is one's note." },
    },
    required: ['text'],
    additionalProperties: false,
  },

  async parse(raw) {
    const { fields, error } = fieldsOf(raw, ['text'], ['about']);
    if (fields === null) return rejected(error);
    if (!isText(fields.text)) return rejected('text is required and must be a non-empty string');
    if (fields.about === undefined) return accepted({ text: fields.text });
    const appointment = typeof fields.about === 'string' ? await getAppointment(fields.about) : null;
    if (appointment === null) return rejected('about must be the id of one of your appointments, received ' + JSON.stringify(fields.about));
    return accepted({ text: fields.text, about: appointment.id });
  },

  async run(params, ctx) {
    const text = /** @type {string} */ (params.text);
    // A channel that may deliver twice gives its own id for the sentence
    // (ADR 0033): the entry is then written once for that id.
    const entry = ctx.clientId === undefined
      ? await writeJournalEntry({ date: ctx.day, text })
      : (await writeJournalEntryOnce({ date: ctx.day, text, clientId: ctx.clientId })).entry;
    // The link goes with the entry: deleting it, by undo or by hand, deletes
    // its links (the adapter's deleteJournalEntry).
    if (typeof params.about === 'string') await createLink({ from: entry.id, to: params.about, rel: 'about', source: ctx.source });
    return { recordRef: entry.id, before: null };
  },

  async isLocked(record) {
    const entry = await getJournalEntry(/** @type {string} */ (record.recordRef));
    if (entry === null || entry.updatedAt !== entry.createdAt) return true;
    return (await getMemoriesDrawnFrom(entry.id)).length > 0;
  },

  async undo(record) {
    await deleteJournalEntry(/** @type {string} */ (record.recordRef));
  },

  async line(params) {
    if (typeof params.about !== 'string') return 'Journal entry added';
    const appointment = await getAppointment(params.about);
    return 'Noted how ' + (appointment?.title ?? 'the appointment') + ' went';
  },
};
