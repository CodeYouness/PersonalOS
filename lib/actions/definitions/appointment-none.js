/**
 * `appointment.none`: the check-in's "nothing to note" about an appointment
 * that has passed -- the answer to "How did it go?" that keeps no entry. It
 * writes nothing but its own record, which is what the day reads to know the
 * question was answered (`pastAppointments`); undo marks it undone, and the
 * question is asked again. Given by tap, never read off a note.
 */

import { getAppointment } from '../../store.js';
import { accepted, fieldsOf, rejected } from '../params.js';

/** @type {import('../registry.js').ActionDefinition} */
export const appointmentNone = {
  name: 'appointment.none',
  risk: 'reversible',
  modelCallable: false,
  schema: {
    type: 'object',
    description: 'Say there is nothing to note about how an appointment went.',
    properties: { appointmentId: { type: 'string', minLength: 1 } },
    required: ['appointmentId'],
    additionalProperties: false,
  },

  async parse(raw) {
    const { fields, error } = fieldsOf(raw, ['appointmentId']);
    if (fields === null) return rejected(error);
    const appointment = typeof fields.appointmentId === 'string' ? await getAppointment(fields.appointmentId) : null;
    if (appointment === null) {
      return rejected('appointmentId must be the id of one of your appointments, received ' + JSON.stringify(fields.appointmentId));
    }
    return accepted({ appointmentId: appointment.id });
  },

  async run(params) {
    return { recordRef: /** @type {string} */ (params.appointmentId), before: null };
  },

  async undo() {
    // Nothing was written but the record, which the registry marks undone.
  },

  async line(params) {
    const appointment = await getAppointment(/** @type {string} */ (params.appointmentId));
    return 'Nothing to note about ' + (appointment?.title ?? 'the appointment');
  },
};
