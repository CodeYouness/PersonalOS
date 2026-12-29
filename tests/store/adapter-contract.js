/**
 * The shared storage-adapter test suite.
 *
 * This is the payoff of putting a contract between the application and its
 * storage: the day a database adapter exists, it runs against this same file
 * and the result is a straight answer to "is it equivalent?". Anything
 * asserted here is behaviour the rest of PersonalOS is allowed to rely on.
 *
 * Not collected on its own -- vitest only picks up *.test.js.
 */

import { beforeEach, describe, expect, it } from 'vitest';

import { ADAPTER_METHODS } from '@/lib/adapters/contract.js';
import { monthOf, shiftDayKey, shiftMonth, today, weekDayKeys, weekdayOf } from '@/lib/domain/dates.js';
import { limits } from '@/personalos.config.js';
import { isActiveOn } from '@/lib/domain/derive/habits.js';

/** Every weekday, ISO 1 (Monday) to 7 (Sunday): a period that has no day off. */
const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];

/**
 * @param {string} label
 * @param {() => Promise<import('@/lib/adapters/contract.js').StoreAdapter>} load
 * @returns {void}
 */
export function runAdapterContract(label, load) {
  describe('storage adapter contract: ' + label, () => {
    /** @type {import('@/lib/adapters/contract.js').StoreAdapter} */
    let store;

    beforeEach(async () => {
      store = await load();
      await store.reset();
    });

    it('implements every method in the contract', () => {
      for (const method of ADAPTER_METHODS) {
        expect(typeof (/** @type {any} */ (store)[method])).toBe('function');
      }
    });

    describe('profile', () => {
      it('reads the seeded profile, categories and all', async () => {
        const profile = await store.getProfile();

        expect(profile.name).toBeTruthy();
        expect(profile.baseCurrency).toBeTruthy();
        expect(Array.isArray(profile.habits)).toBe(true);
        // Categories are personal data configured in the profile, exactly
        // like habits. "Pizzeria" is not a constant the template ships.
        expect(Array.isArray(profile.financeCategories)).toBe(true);
      });

      it('merges a patch and persists it', async () => {
        await store.updateProfile({ focus: 'Rewrite the onboarding email' });
        const profile = await store.getProfile();

        expect(profile.focus).toBe('Rewrite the onboarding email');
        expect(profile.calorieTarget).toBeGreaterThan(0);
      });

      it('rejects an unknown field in a patch', async () => {
        const patch = /** @type {any} */ ({ nickname: 'Jay' });
        await expect(store.updateProfile(patch)).rejects.toThrow();
      });

      it('accepts a well-formed habits patch', async () => {
        const habits = /** @type {import('@/lib/domain/types.js').Habit[]} */ ([
          { id: 'habit_x', label: 'Stretch', type: 'check', periods: [{ from: '2026-01-01', to: null, days: ALL_DAYS, target: null }] },
          { id: 'habit_y', label: 'Water', type: 'counter', periods: [{ from: '2026-01-01', to: '2026-02-01', days: ALL_DAYS, target: 6 }] },
        ]);
        await store.updateProfile({ habits });
        const profile = await store.getProfile();

        expect(profile.habits).toEqual(habits);
      });

      it('rejects a habit with a type outside the closed vocabulary', async () => {
        const habits = /** @type {any} */ ([
          { id: 'habit_x', label: 'Stretch', type: 'bogus', periods: [{ from: '2026-01-01', to: null, days: ALL_DAYS, target: null }] },
        ]);
        await expect(store.updateProfile({ habits })).rejects.toThrow();
      });

      it('rejects a check habit that carries a target', async () => {
        const habits = /** @type {any} */ ([
          { id: 'habit_x', label: 'Stretch', type: 'check', periods: [{ from: '2026-01-01', to: null, days: ALL_DAYS, target: 5 }] },
        ]);
        await expect(store.updateProfile({ habits })).rejects.toThrow();
      });

      it('rejects a counter habit without a valid target', async () => {
        const habits = /** @type {any} */ ([
          { id: 'habit_x', label: 'Water', type: 'counter', periods: [{ from: '2026-01-01', to: null, days: ALL_DAYS, target: null }] },
        ]);
        await expect(store.updateProfile({ habits })).rejects.toThrow();
      });

      it('rejects a habit with an empty label', async () => {
        const habits = /** @type {any} */ ([
          { id: 'habit_x', label: '   ', type: 'check', periods: [{ from: '2026-01-01', to: null, days: ALL_DAYS, target: null }] },
        ]);
        await expect(store.updateProfile({ habits })).rejects.toThrow();
      });

      it('rejects a habit with malformed periods', async () => {
        const habits = /** @type {any} */ ([
          { id: 'habit_x', label: 'Stretch', type: 'check', periods: [{ from: 'not-a-day', to: null, days: ALL_DAYS, target: null }] },
        ]);
        await expect(store.updateProfile({ habits })).rejects.toThrow();
      });

      it('rejects a period with no days, a weekday outside 1-7, a repeated or an unordered weekday', async () => {
        for (const days of [[], [0, 1], [1, 8], [1, 1, 2], [3, 1], [1.5], 'every day']) {
          const habits = /** @type {any} */ ([
            { id: 'habit_x', label: 'Stretch', type: 'check', periods: [{ from: '2026-01-01', to: null, days, target: null }] },
          ]);
          await expect(store.updateProfile({ habits })).rejects.toThrow();
        }
      });

      it('rejects a target on the habit itself: a period carries it (ADR 0029)', async () => {
        const habits = /** @type {any} */ ([
          {
            id: 'habit_x', label: 'Water', type: 'counter', target: 8,
            periods: [{ from: '2026-01-01', to: null, days: ALL_DAYS, target: 8 }],
          },
        ]);
        await expect(store.updateProfile({ habits })).rejects.toThrow();
      });

      it('rejects a habit with no periods at all', async () => {
        const habits = /** @type {any} */ ([
          { id: 'habit_x', label: 'Stretch', type: 'check', periods: [] },
        ]);
        await expect(store.updateProfile({ habits })).rejects.toThrow();
      });
    });

    describe('habits', () => {
      it('creates a habit with a server-assigned id and a period open at today', async () => {
        const before = (await store.getProfile()).habits.length;
        const habit = await store.createHabit({ label: 'Stretch before bed', type: 'check', target: null });

        expect(habit.id.startsWith('habit_')).toBe(true);
        expect(habit.periods).toEqual([{ from: today(), to: null, days: ALL_DAYS, target: null }]);
        expect((await store.getProfile()).habits).toHaveLength(before + 1);
      });

      it('creates a counter habit with its target', async () => {
        const habit = await store.createHabit({ label: 'Pages read', type: 'counter', target: 20 });
        expect(habit.periods).toEqual([{ from: today(), to: null, days: ALL_DAYS, target: 20 }]);
      });

      it('creates a habit on the days it names, stored Monday first', async () => {
        const habit = await store.createHabit({ label: 'Gym', type: 'check', target: null, days: [5, 1, 3] });
        expect(habit.periods).toEqual([{ from: today(), to: null, days: [1, 3, 5], target: null }]);
      });

      it('refuses a create on no day, a weekday outside 1-7 or a repeated one', async () => {
        for (const days of [[], [0], [8], [1, 1], [2.5], 'weekdays']) {
          await expect(
            store.createHabit(/** @type {any} */ ({ label: 'Gym', type: 'check', target: null, days }))
          ).rejects.toThrow(/days/);
        }
      });

      it('a change of days opens one period from today; days and target together are still one', async () => {
        const before = (await store.getProfile()).habits.find((habit) => habit.id === 'habit_water');
        const opened = before?.periods.at(-1);
        if (opened === undefined || opened.from === today()) throw new Error('the seed water habit must start before today');

        const changed = await store.updateHabit('habit_water', { days: [1, 3, 5], target: 10 });
        expect(changed.periods).toEqual([
          ...(before?.periods.slice(0, -1) ?? []),
          { ...opened, to: today() },
          { from: today(), to: null, days: [1, 3, 5], target: 10 },
        ]);
      });

      it('a second change of days on the same day amends the period opened today', async () => {
        const first = await store.updateHabit('habit_move', { days: [1, 3, 5] });
        const second = await store.updateHabit('habit_move', { days: [2, 4] });

        expect(second.periods).toHaveLength(first.periods.length);
        expect(second.periods.at(-1)).toEqual({ ...first.periods.at(-1), days: [2, 4] });
      });

      it('saving the days already there, in any order, changes nothing', async () => {
        const before = (await store.getProfile()).habits.find((habit) => habit.id === 'habit_move');
        expect(await store.updateHabit('habit_move', { days: [7, 6, 5, 4, 3, 2, 1] })).toEqual(before);
      });

      it('refuses a change of days on an archived habit, and a malformed set of days', async () => {
        await expect(store.updateHabit('habit_read', { days: [] })).rejects.toThrow(/days/);
        await expect(store.updateHabit('habit_read', { days: [1, 1] })).rejects.toThrow(/days/);
        await store.updateHabit('habit_read', { archived: true });
        await expect(store.updateHabit('habit_read', { days: [1, 3, 5] })).rejects.toThrow(/restore/);
      });

      it('rejects a create with a bad label, type or target', async () => {
        await expect(store.createHabit(/** @type {any} */ ({ label: '  ', type: 'check', target: null }))).rejects.toThrow();
        await expect(store.createHabit(/** @type {any} */ ({ label: 'X', type: 'bogus', target: null }))).rejects.toThrow();
        await expect(store.createHabit(/** @type {any} */ ({ label: 'X', type: 'counter', target: 0 }))).rejects.toThrow();
        await expect(store.createHabit(/** @type {any} */ ({ label: 'X', type: 'check', target: 5 }))).rejects.toThrow();
      });

      it('renames a habit and changes a counter target', async () => {
        await store.updateHabit('habit_move', { label: 'Move for 45 minutes' });
        await store.updateHabit('habit_water', { target: 10 });

        const habits = (await store.getProfile()).habits;
        expect(habits.find((habit) => habit.id === 'habit_move')?.label).toBe('Move for 45 minutes');
        expect(habits.find((habit) => habit.id === 'habit_water')?.periods.at(-1)?.target).toBe(10);
      });

      it('a target change closes the open period at today and opens one from today, so the past keeps its target', async () => {
        const before = (await store.getProfile()).habits.find((habit) => habit.id === 'habit_water');
        const opened = before?.periods.at(-1);
        if (opened === undefined || opened.from === today()) throw new Error('the seed water habit must start before today');

        const changed = await store.updateHabit('habit_water', { target: 10 });
        expect(changed.periods).toEqual([
          ...(before?.periods.slice(0, -1) ?? []),
          { ...opened, to: today() },
          { from: today(), to: null, days: opened.days, target: 10 },
        ]);
      });

      it('a second change on the same day amends the period opened today', async () => {
        const first = await store.updateHabit('habit_water', { target: 10 });
        const second = await store.updateHabit('habit_water', { target: 12 });

        expect(second.periods).toHaveLength(first.periods.length);
        expect(second.periods.slice(0, -1)).toEqual(first.periods.slice(0, -1));
        expect(second.periods.at(-1)).toEqual({ ...first.periods.at(-1), target: 12 });
      });

      it('changing the target back on the same day leaves the habit as it was that morning', async () => {
        const before = (await store.getProfile()).habits.find((habit) => habit.id === 'habit_water');
        const target = /** @type {number} */ (before?.periods.at(-1)?.target);

        await store.updateHabit('habit_water', { target: target + 2 });
        expect(await store.updateHabit('habit_water', { target })).toEqual(before);
      });

      it('refuses a change and an archive or a restore in one patch: restore first, then change', async () => {
        await expect(store.updateHabit('habit_water', { archived: true, target: 10 })).rejects.toThrow(/restore/);
        await store.updateHabit('habit_water', { archived: true });
        await expect(store.updateHabit('habit_water', { archived: false, target: 10 })).rejects.toThrow(/restore/);
      });

      it('saving the target already there changes nothing', async () => {
        const before = (await store.getProfile()).habits.find((habit) => habit.id === 'habit_water');
        const current = before?.periods.at(-1)?.target;
        expect(await store.updateHabit('habit_water', { target: /** @type {number} */ (current) })).toEqual(before);
      });

      it('refuses a target change on an archived habit: restore it first', async () => {
        await store.updateHabit('habit_water', { archived: true });
        await expect(store.updateHabit('habit_water', { target: 10 })).rejects.toThrow(/restore/);
      });

      it('restoring reopens with the last period\'s days and target', async () => {
        await store.updateProfile({
          habits: [
            {
              id: 'habit_gym', label: 'Gym', type: 'counter',
              periods: [{ from: shiftDayKey(today(), -30), to: shiftDayKey(today(), -10), days: [1, 3, 5], target: 2 }],
            },
          ],
        });

        const restored = await store.updateHabit('habit_gym', { archived: false });
        expect(restored.periods.at(-1)).toEqual({ from: today(), to: null, days: [1, 3, 5], target: 2 });
      });

      it('refuses to change a habit type', async () => {
        await expect(store.updateHabit('habit_move', /** @type {any} */ ({ type: 'counter' }))).rejects.toThrow();
      });

      it('refuses a target on a check habit and an unknown id', async () => {
        await expect(store.updateHabit('habit_move', { target: 4 })).rejects.toThrow();
        await expect(store.updateHabit('habit_nope', { label: 'X' })).rejects.toThrow();
      });

      it('archiving closes the open period at today and restoring opens a new one', async () => {
        const archived = await store.updateHabit('habit_move', { archived: true });
        expect(archived.periods.at(-1)?.to).toBe(today());

        const restored = await store.updateHabit('habit_move', { archived: false });
        expect(restored.periods).toHaveLength(2);
        expect(restored.periods.at(-1)).toEqual({ ...archived.periods.at(-1), from: today(), to: null });
      });

      it('leaves the gap between an archive and a later restore inactive', async () => {
        // Archiving and restoring on the same day would make a zero-width
        // gap, which proves nothing. Only a day in between does.
        const gapStart = shiftDayKey(today(), -10);
        await store.updateProfile({
          habits: [
            {
              id: 'habit_gap',
              label: 'Gap',
              type: 'check',
              periods: [{ from: shiftDayKey(today(), -30), to: gapStart, days: ALL_DAYS, target: null }],
            },
          ],
        });

        const restored = await store.updateHabit('habit_gap', { archived: false });
        expect(restored.periods).toHaveLength(2);
        expect(isActiveOn(restored, shiftDayKey(today(), -20))).toBe(true);
        expect(isActiveOn(restored, shiftDayKey(today(), -5))).toBe(false);
        expect(isActiveOn(restored, today())).toBe(true);
      });

      it('archiving an archived habit and restoring an active one change nothing', async () => {
        const archived = await store.updateHabit('habit_move', { archived: true });
        expect(await store.updateHabit('habit_move', { archived: true })).toEqual(archived);

        const active = await store.getProfile().then((p) => p.habits.find((h) => h.id === 'habit_read'));
        expect(await store.updateHabit('habit_read', { archived: false })).toEqual(active);
      });

      it('reorders habits to an exact permutation of the existing ids', async () => {
        const ids = (await store.getProfile()).habits.map((habit) => habit.id);
        const reversed = [...ids].reverse();

        const reordered = await store.reorderHabits(reversed);
        expect(reordered.map((habit) => habit.id)).toEqual(reversed);
        expect((await store.getProfile()).habits.map((habit) => habit.id)).toEqual(reversed);
      });

      it('rejects an order that is not a permutation of the existing ids', async () => {
        const ids = (await store.getProfile()).habits.map((habit) => habit.id);
        await expect(store.reorderHabits(ids.slice(1))).rejects.toThrow();
        await expect(store.reorderHabits([...ids, 'habit_nope'])).rejects.toThrow();
        await expect(store.reorderHabits([...ids.slice(1), ids[1]])).rejects.toThrow();
        await expect(store.reorderHabits(/** @type {any} */ ('not-an-array'))).rejects.toThrow();
      });
    });

    describe('tasks', () => {
      it('creates a task at the head of its band and pushes the others down', async () => {
        const before = (await store.getTasks()).filter((task) => task.band === 'today');
        const created = await store.createTask({ title: 'Call the accountant' });
        const after = await store.getTasks();

        expect(created.position).toBe(0);
        expect(created.band).toBe('today');
        expect(created.bandSetOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        for (const task of before) {
          const moved = after.find((candidate) => candidate.id === task.id);
          expect(moved?.position).toBe(task.position + 1);
        }
      });

      it('refuses to create a task that is already overdue', async () => {
        // Being late is something that happens to a task, never how it
        // starts. `overdue` is not even in the band vocabulary.
        await expect(store.createTask({ title: 'Late', band: 'overdue' })).rejects.toThrow();
      });

      it('restarts the clock when the band is changed', async () => {
        const created = await store.createTask({ title: 'Draft the invoice' });
        const updated = await store.updateTask(created.id, { band: 'week' });

        // Without this, a task dragged out of the overdue column would keep
        // deriving as late and snap straight back.
        expect(updated.band).toBe('week');
        expect(updated.bandSetOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      });

      it('refuses an empty title or an unknown temperature', async () => {
        await expect(store.createTask({ title: '   ' })).rejects.toThrow();
        await expect(
          store.createTask({ title: 'Fine', temperature: 'lukewarm' })
        ).rejects.toThrow();
      });

      it('keeps a completed task in the data', async () => {
        const created = await store.createTask({ title: 'Renew the domain' });
        await store.updateTask(created.id, { completedAt: new Date().toISOString() });
        const found = await store.getTask(created.id);

        expect(found).not.toBeNull();
        expect(found?.completedAt).toBeTruthy();
      });

      it('rejects an unknown field in a patch, leaving the record unchanged', async () => {
        const created = await store.createTask({ title: 'Something' });

        await expect(store.updateTask(created.id, { notAField: 'x' })).rejects.toThrow();

        expect(await store.getTask(created.id)).toEqual(created);
      });

      it('rejects a wrongly typed value for a known field', async () => {
        const created = await store.createTask({ title: 'Something' });

        await expect(
          store.updateTask(created.id, { title: { not: 'a string' } })
        ).rejects.toThrow();
      });

      it('reports an unknown id instead of failing silently', async () => {
        expect(await store.getTask('task_nope')).toBeNull();
        await expect(store.updateTask('task_nope', { note: 'x' })).rejects.toThrow();
        await expect(store.deleteTask('task_nope')).rejects.toThrow();
      });

      it('takes its links with it when deleted', async () => {
        const person = await store.createPerson({ name: 'Ana Duarte' });
        const task = await store.createTask({ title: 'Temporary' });
        await store.createLink({ from: task.id, to: person.id, rel: 'involves' });

        await store.deleteTask(task.id);

        expect(await store.getTask(task.id)).toBeNull();
        // A link to a deleted entity is an edge pointing at nothing, which is
        // worse than no edge at all.
        expect(await store.getLinks({ from: task.id })).toHaveLength(0);
      });
    });

    describe('appointments', () => {
      it('reads the seeded appointments', async () => {
        const appointments = await store.getAppointments();

        expect(Array.isArray(appointments)).toBe(true);
        for (const appointment of appointments) {
          expect(appointment.id).toMatch(/^appointment_/);
          expect(appointment.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
          expect(appointment.startTime).toMatch(/^\d{2}:\d{2}$/);
        }
      });

      it('creates an appointment with no end time, an empty note and confirmed by default', async () => {
        const created = await store.createAppointment({
          title: 'Riunione con Marco',
          date: '2026-09-10',
          startTime: '15:00',
        });

        expect(created.id).toMatch(/^appointment_/);
        expect(created.endTime).toBeNull();
        expect(created.origin).toBeNull();
        expect(created.note).toBe('');
        expect(created.confirmed).toBe(true);
        expect(await store.getAppointment(created.id)).toEqual(created);
      });

      it('updates the note and confirmed flag, and rejects an unknown field', async () => {
        const created = await store.createAppointment({
          title: 'Riunione con Marco',
          date: '2026-09-10',
          startTime: '15:00',
        });

        const updated = await store.updateAppointment(created.id, {
          note: 'bring the contract',
          confirmed: false,
        });

        expect(updated.note).toBe('bring the contract');
        expect(updated.confirmed).toBe(false);
        // title/date/startTime are the source's to overwrite on a re-sync,
        // never a hand patch -- upsertAppointmentByOrigin is the only path
        // that touches them.
        await expect(
          store.updateAppointment(created.id, { title: 'Renamed' })
        ).rejects.toThrow();
      });

      it('upserts a synced appointment without touching the note a user added', async () => {
        const origin = {
          source: 'google-calendar', externalId: 'evt-1', syncedAt: '2026-09-09T00:00:00.000Z',
        };
        const synced = await store.createAppointment({
          title: 'Dentist', date: '2026-09-10', startTime: '15:00', origin, source: 'integration',
        });
        await store.updateAppointment(synced.id, { note: 'ask about the retainer' });

        // The calendar moved the meeting by 30 minutes on the next sync.
        const resynced = await store.upsertAppointmentByOrigin({
          title: 'Dentist appointment', date: '2026-09-10', startTime: '15:30', origin,
        });

        expect(resynced.id).toBe(synced.id);
        expect(resynced.startTime).toBe('15:30');
        expect(resynced.title).toBe('Dentist appointment');
        // THIS is the assertion the whole two-zone design (ADR 0014) exists for.
        expect(resynced.note).toBe('ask about the retainer');
      });

      it('makes one appointment when the same event is upserted twice at once', async () => {
        const origin = { source: 'google-calendar', externalId: 'evt-twice', syncedAt: '2026-09-09T00:00:00.000Z' };
        const input = { title: 'Dentist', date: '2026-09-10', startTime: '15:00', origin };
        const [first, second] = await Promise.all([store.upsertAppointmentByOrigin(input), store.upsertAppointmentByOrigin(input)]);
        expect(second.id).toBe(first.id);
        expect((await store.getAppointments()).filter((appointment) => appointment.origin?.externalId === 'evt-twice')).toHaveLength(1);
      });

      it('refuses a missing or malformed date or time', async () => {
        await expect(
          store.createAppointment({ title: 'x', date: 'thursday', startTime: '15:00' })
        ).rejects.toThrow();
        await expect(
          store.createAppointment({ title: 'x', date: '2026-09-10', startTime: '3pm' })
        ).rejects.toThrow();
        await expect(store.createAppointment({ title: 'x', date: '2026-09-10' })).rejects.toThrow();
      });

      it('reports an unknown id instead of failing silently', async () => {
        expect(await store.getAppointment('appointment_nope')).toBeNull();
        await expect(store.deleteAppointment('appointment_nope')).rejects.toThrow();
      });

      it('takes its links with it when deleted', async () => {
        const person = await store.createPerson({ name: 'Ana Duarte' });
        const appointment = await store.createAppointment({
          title: 'Temporary',
          date: '2026-09-10',
          startTime: '15:00',
        });
        await store.createLink({ from: appointment.id, to: person.id, rel: 'involves' });

        await store.deleteAppointment(appointment.id);

        expect(await store.getAppointment(appointment.id)).toBeNull();
        expect(await store.getLinks({ from: appointment.id })).toHaveLength(0);
      });
    });

    describe('links', () => {
      it('relates two entities and finds them from either end', async () => {
        const person = await store.createPerson({ name: 'Ana Duarte' });
        const task = await store.createTask({ title: 'Call Ana' });
        await store.createLink({ from: task.id, to: person.id, rel: 'involves' });

        expect(await store.getLinks({ from: task.id, rel: 'involves' })).toHaveLength(1);
        expect(await store.getLinks({ to: person.id, rel: 'involves' })).toHaveLength(1);
      });

      it('is a set, not a bag', async () => {
        const person = await store.createPerson({ name: 'Ana Duarte' });
        const task = await store.createTask({ title: 'Call Ana' });
        await store.createLink({ from: task.id, to: person.id, rel: 'involves' });
        await store.createLink({ from: task.id, to: person.id, rel: 'involves' });

        // Saying the same thing twice is one fact, not two.
        expect(await store.getLinks({ from: task.id })).toHaveLength(1);
      });

      it('refuses a relation outside the vocabulary', async () => {
        const task = await store.createTask({ title: 'Anything' });
        const person = await store.createPerson({ name: 'Ana Duarte' });

        // An open vocabulary becomes unqueryable within a year, because
        // nobody remembers whether it was belongs_to, belongsTo or parent.
        await expect(
          store.createLink({ from: task.id, to: person.id, rel: 'has_a_thing_with' })
        ).rejects.toThrow();
      });

      it('refuses a malformed reference and a self-link', async () => {
        const task = await store.createTask({ title: 'Anything' });

        await expect(store.createLink({ from: 'nope', to: task.id, rel: 'about' })).rejects.toThrow();
        await expect(
          store.createLink({ from: task.id, to: task.id, rel: 'about' })
        ).rejects.toThrow();
      });
    });

    describe('people', () => {
      it('creates and updates a person', async () => {
        const created = await store.createPerson({ name: 'Ana Duarte', kind: 'client' });
        const updated = await store.updatePerson(created.id, { organization: 'Beacon' });

        expect(updated.name).toBe('Ana Duarte');
        expect(updated.organization).toBe('Beacon');
        expect(await store.getPerson('person_nope')).toBeNull();
      });

      it('refuses a person without a name', async () => {
        await expect(store.createPerson({ name: '' })).rejects.toThrow();
      });

      it('rejects an unknown field in a patch', async () => {
        const created = await store.createPerson({ name: 'Ana Duarte' });

        await expect(
          store.updatePerson(created.id, { favoriteColor: 'blue' })
        ).rejects.toThrow();
      });
    });

    describe('goals', () => {
      it('stores goals as their own collection so nothing can expire them', async () => {
        // A habit belongs to a day; a promise does not. There is no period
        // logic anywhere near goals, and horizon is a label, not an expiry.
        const goal = await store.createGoal({ name: 'Sign the contract', horizon: 'week' });
        await store.updateDailyLog('2026-04-09', { habits: { habit_read: true } });

        const goals = await store.getGoals();
        expect(goals.find((entry) => entry.id === goal.id)?.name).toBe('Sign the contract');
      });

      it('supports a project as a goal with children', async () => {
        // Deliberately not a separate entity: a project is an objective with
        // things hanging off it, and a second collection would earn nothing.
        const project = await store.createGoal({ name: 'Launch the course', kind: 'project' });
        const task = await store.createTask({ title: 'Record module 1' });
        await store.createLink({ from: task.id, to: project.id, rel: 'belongs_to' });

        expect(project.kind).toBe('project');
        expect(await store.getLinks({ to: project.id, rel: 'belongs_to' })).toHaveLength(1);
      });

      it('sets horizonSetOn to today when a goal is made', async () => {
        const goal = await store.createGoal({ name: 'Ship it', horizon: 'month' });

        expect(goal.horizonSetOn).toBe(today());
      });

      it('restarts horizonSetOn when the horizon changes, and only then', async () => {
        // Changing the horizon is making the promise again (ADR 0021);
        // choosing the one it already has is not.
        const same = await store.updateGoal('goal_seed_1', { horizon: 'week' });
        expect(same.horizonSetOn).toBe('2026-01-02');

        const renamed = await store.updateGoal('goal_seed_1', { name: 'Close Nordis' });
        expect(renamed.horizonSetOn).toBe('2026-01-02');

        const changed = await store.updateGoal('goal_seed_1', { horizon: 'month' });
        expect(changed.horizonSetOn).toBe(today());
      });

      it('refuses to edit a done goal until it is reopened', async () => {
        // What you closed stays as you closed it; only `done` itself moves.
        await store.updateGoal('goal_seed_1', { done: true });

        await expect(store.updateGoal('goal_seed_1', { name: 'Close Nordis' })).rejects.toThrow(/reopen/);
        expect((await store.updateGoal('goal_seed_1', { done: false })).done).toBe(false);
        expect((await store.updateGoal('goal_seed_1', { name: 'Close Nordis' })).name).toBe('Close Nordis');
      });

      it('rejects an unknown field in a patch', async () => {
        const goal = await store.createGoal({ name: 'Ship it' });

        await expect(
          store.updateGoal(goal.id, { deadline: '2026-01-01' })
        ).rejects.toThrow();
      });
    });

    describe('captures', () => {
      it('records how the destination was decided', async () => {
        // Without this field an expired API key looks like a model that
        // quietly got worse: the fallback keeps working and nothing says so.
        const capture = await store.createCapture({
          text: 'paid 340 for the accountant',
          destination: 'finance',
          route: 'rules',
        });

        expect(capture.route).toBe('rules');
        expect(capture.destination).toBe('finance');
      });

      it('refuses an origin outside the vocabulary and defaults a missing one to bar', async () => {
        await expect(
          store.createCapture({ text: 'something', destination: 'memory', origin: 'fax' })
        ).rejects.toThrow();
        const bare = await store.createCapture({ text: 'something', destination: 'memory' });
        expect(bare.origin).toBe('bar');
        const phone = await store.createCapture({ text: 'something', destination: 'memory', origin: 'shortcut' });
        expect(phone.origin).toBe('shortcut');
      });

      it('dates a capture when it was said, which is when it was written unless told otherwise', async () => {
        const bare = await store.createCapture({ text: 'something', destination: 'memory' });
        expect(bare.saidAt).toBe(bare.createdAt);

        const late = await store.createCapture({
          text: 'something else',
          destination: 'memory',
          saidAt: '2026-03-01T21:00:00.000Z',
        });
        expect(late.saidAt).toBe('2026-03-01T21:00:00.000Z');
        expect(late.createdAt).not.toBe(late.saidAt);

        await expect(
          store.createCapture({ text: 'x', destination: 'memory', saidAt: 'last night' })
        ).rejects.toThrow();
      });

      it('refuses a destination that is not in the canonical list', async () => {
        await expect(
          store.createCapture({ text: 'something', destination: 'errands' })
        ).rejects.toThrow();
      });

      it('returns the most recent first and honours a limit', async () => {
        await store.createCapture({ text: 'first', destination: 'memory' });
        await store.createCapture({ text: 'second', destination: 'memory' });
        const captures = await store.getCaptures({ limit: 1 });

        expect(captures).toHaveLength(1);
        expect(captures[0].text).toBe('second');
      });

      it('reads a single capture by id, or null', async () => {
        const capture = await store.createCapture({ text: 'first', destination: 'memory' });

        expect(await store.getCapture(capture.id)).toEqual(capture);
        expect(await store.getCapture('capture_missing')).toBeNull();
      });

      it('updates only the destination, and rejects any other field', async () => {
        const capture = await store.createCapture({ text: 'first', destination: 'memory' });

        const updated = await store.updateCapture(capture.id, { destination: 'nutrition' });
        expect(updated.destination).toBe('nutrition');
        // route describes how the ORIGINAL destination was decided and is
        // never rewritten by a correction (ADR-0013).
        expect(updated.route).toBe(capture.route);

        await expect(
          store.updateCapture(capture.id, /** @type {any} */ ({ text: 'rewritten' }))
        ).rejects.toThrow();
      });
    });

    describe('search (ADR 0087)', () => {
      it('finds every word as the start of a word, ignoring case and accents, newest day first', async () => {
        const older = await store.createJournalEntry({ date: '2026-04-01', text: 'Caffè e cornetto al bar con Marta.' });
        const newer = await store.createJournalEntry({ date: '2026-04-03', text: 'Ancora un CAFFE, poi la palestra.' });
        await store.createJournalEntry({ date: '2026-04-02', text: 'Niente di speciale.' });

        const hits = await store.search('caffe');
        const journal = hits.filter((hit) => hit.kind === 'journal');

        expect(journal.map((hit) => hit.id)).toEqual([newer.id, older.id]);
        expect(journal[0]).toEqual({ kind: 'journal', id: newer.id, day: '2026-04-03', text: 'Ancora un CAFFE, poi la palestra.' });
        expect((await store.search('corn MARTA')).map((hit) => hit.id)).toEqual([older.id]);
        expect(await store.search('cornetto palestra')).toEqual([]);
      });

      it('reads tasks, people and a change made after they were written, and forgets what was deleted', async () => {
        const task = await store.createTask({ title: 'Chiamare il commercialista' });
        const person = await store.createPerson({ name: 'Giulia Verdi', organization: 'Studio Zeta', note: '' });

        expect((await store.search('commerc')).map((hit) => hit.id)).toContain(task.id);
        expect((await store.search('zeta')).map((hit) => hit.id)).toEqual([person.id]);

        await store.updateTask(task.id, { title: 'Pagare la bolletta' });
        expect((await store.search('commerc')).map((hit) => hit.id)).not.toContain(task.id);
        expect((await store.search('bollet')).map((hit) => hit.id)).toContain(task.id);

        await store.deleteTask(task.id);
        expect((await store.search('bollet')).map((hit) => hit.id)).not.toContain(task.id);
      });

      it('finds nothing for a query with no word, and caps the results', async () => {
        for (const day of ['2026-04-01', '2026-04-02', '2026-04-03']) {
          await store.createJournalEntry({ date: day, text: 'zanzara ' + day });
        }
        expect(await store.search('  ?! ')).toEqual([]);
        expect(await store.search('zanzara', { limit: 2 })).toHaveLength(2);
        await expect(store.search('zanzara', { limit: 0 })).rejects.toThrow();
      });
    });

    describe('journal and memory', () => {
      it('keeps several entries on the same day', async () => {
        // A morning thought and an evening one are two things, not a
        // document to be merged.
        await store.createJournalEntry({ date: '2026-04-02', text: 'Slow start.' });
        await store.createJournalEntry({ date: '2026-04-02', text: 'Better after lunch.' });

        const entries = await store.getJournalEntries('2026-04-02', '2026-04-02');
        expect(entries).toHaveLength(2);
        expect(entries[0].text).toBe('Slow start.');
      });

      it('refuses an extracted memory that cannot say where it came from', async () => {
        // This is the rule that stops the archive filling with confident
        // claims nothing backs. A memory is a reading of something you wrote.
        await expect(
          store.createMemoryEntry({
            type: 'decision',
            content: 'Decided to switch banks.',
            source: 'journal',
          })
        ).rejects.toThrow();
      });

      it('links an extracted memory to its origin', async () => {
        const entry = await store.createJournalEntry({
          date: '2026-04-02',
          text: 'The two-phase pricing felt right when I said it out loud.',
        });
        const memory = await store.createMemoryEntry({
          type: 'decision',
          content: 'Going with two-phase pricing.',
          source: 'journal',
          derivedFrom: entry.id,
          confidence: 0.8,
        });

        const provenance = await store.getLinks({ from: memory.id, rel: 'derived_from' });
        expect(provenance).toHaveLength(1);
        expect(provenance[0].to).toBe(entry.id);
      });

      it('leaves the journal alone when a memory is deleted', async () => {
        const entry = await store.createJournalEntry({ date: '2026-04-02', text: 'Something.' });
        const memory = await store.createMemoryEntry({
          type: 'observation',
          content: 'Something happened.',
          source: 'journal',
          derivedFrom: entry.id,
        });

        await store.deleteMemoryEntry(memory.id);

        // The writing is the primary record. The memory was only a reading
        // of it, and removing a reading never removes what was read.
        expect(await store.getJournalEntry(entry.id)).not.toBeNull();
      });

      it('filters memory by type', async () => {
        await store.createMemoryEntry({ type: 'preference', content: 'Prefers passive investing.' });
        const preferences = await store.getMemoryEntries({ type: 'preference' });

        expect(preferences.length).toBeGreaterThanOrEqual(1);
        expect(preferences.every((entry) => entry.type === 'preference')).toBe(true);
      });

      it('accepts a validity window, because knowledge expires', async () => {
        const memory = await store.createMemoryEntry({
          type: 'preference',
          content: 'Commuting by bike.',
          validFrom: '2026-01-01',
          validUntil: '2026-06-30',
        });

        expect(memory.validFrom).toBe('2026-01-01');
        expect(memory.validUntil).toBe('2026-06-30');
      });

      it('rejects an unknown field in a memory patch', async () => {
        const memory = await store.createMemoryEntry({ type: 'fact', content: 'Something true.' });

        await expect(
          store.updateMemoryEntry(memory.id, { verified: true })
        ).rejects.toThrow();
      });

      it('rejects an unknown field in a journal patch', async () => {
        const entry = await store.createJournalEntry({ date: '2026-04-02', text: 'Something.' });

        await expect(
          store.updateJournalEntry(entry.id, { mood: 'good' })
        ).rejects.toThrow();
      });
    });

    describe('events', () => {
      it('records a typed event with a day key for the timeline', async () => {
        const task = await store.createTask({ title: 'Something' });
        const event = await store.recordEvent({ type: 'task.completed', subject: task.id });

        expect(event.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(event.subject).toBe(task.id);
      });

      it('refuses a type outside the vocabulary', async () => {
        await expect(store.recordEvent({ type: 'something.happened' })).rejects.toThrow();
      });

      it('queries a day range', async () => {
        await store.recordEvent({ type: 'journal.written', date: '2026-04-01', subject: null });
        await store.recordEvent({ type: 'journal.written', date: '2026-04-05', subject: null });

        const inRange = await store.getEvents({ from: '2026-04-01', to: '2026-04-02' });
        expect(inRange.every((event) => event.date <= '2026-04-02')).toBe(true);
      });
    });

    describe('daily logs', () => {
      it('returns an empty log for a day nothing was written to', async () => {
        const log = await store.getDailyLog('2020-03-01');

        expect(log.date).toBe('2020-03-01');
        expect(log.meals).toEqual([]);
        expect(log.habits).toEqual({});
      });

      it('creates the day on first write and merges afterwards', async () => {
        await store.updateDailyLog('2026-04-02', { habits: { habit_move: true } });
        await store.updateDailyLog('2026-04-02', {
          meals: [
            {
              id: 'meal_test', time: '12:30', name: 'Soup',
              calories: 300, protein: 10, carbs: 40, fat: 8, estimated: true,
            },
          ],
        });
        const log = await store.getDailyLog('2026-04-02');

        expect(log.habits).toEqual({ habit_move: true });
        expect(log.meals).toHaveLength(1);
      });

      it('adds a meal to its day, finds it by id, and deletes it', async () => {
        const meal = await store.createMeal({ date: '2026-04-02', time: null, name: 'Pizza' });

        expect(meal).toMatchObject({ name: 'Pizza', time: null, calories: null, fat: null, estimated: false });
        expect(meal.updatedAt).toBe(meal.createdAt);
        expect((await store.getDailyLog('2026-04-02')).meals).toEqual([meal]);
        expect(await store.getMeal(meal.id)).toEqual(meal);

        await store.deleteMeal(meal.id);
        expect(await store.getMeal(meal.id)).toBeNull();
        await expect(store.deleteMeal(meal.id)).rejects.toThrow();
      });

      it('refuses a meal on a future day, or with a number that is not a non-negative integer', async () => {
        const base = { date: '2026-04-02', time: '12:30', name: 'Soup' };
        await expect(store.createMeal({ ...base, date: '2999-01-01' })).rejects.toThrow(/future/);
        await expect(store.createMeal({ ...base, calories: -1 })).rejects.toThrow(/calories/);
        await expect(store.createMeal({ ...base, fat: 2.5 })).rejects.toThrow(/fat/);
        await expect(store.createMeal({ ...base, time: '1pm' })).rejects.toThrow(/time/);
        await expect(store.createMeal({ ...base, time: '25:70' })).rejects.toThrow(/time/);
      });

      it('adds a measurement to its day, finds it by id, and deletes it with its links', async () => {
        const weight = await store.createMeasurement({ date: '2026-04-02', metric: 'weight', value: 74.6, recordedAt: null });

        expect(weight).toMatchObject({ metric: 'weight', value: 74.6, unit: 'kg', recordedAt: null });
        expect(weight.updatedAt).toBe(weight.createdAt);
        expect((await store.getDailyLog('2026-04-02')).measurements).toEqual([weight]);
        expect(await store.getMeasurement(weight.id)).toEqual(weight);

        await store.createLink({ from: 'capture_seed_1', to: weight.id, rel: 'about' });
        await store.deleteMeasurement(weight.id);
        expect(await store.getMeasurement(weight.id)).toBeNull();
        expect(await store.getLinks({ to: weight.id })).toHaveLength(0);
        await expect(store.deleteMeasurement(weight.id)).rejects.toThrow();
      });

      it('refuses a measurement of an unknown metric, a non-positive value, or a future day', async () => {
        const base = { date: '2026-04-02', metric: 'weight', value: 74.6, recordedAt: null };
        await expect(store.createMeasurement({ ...base, metric: 'mood' })).rejects.toThrow(/metric/);
        await expect(store.createMeasurement({ ...base, value: 0 })).rejects.toThrow(/value/);
        await expect(store.createMeasurement({ ...base, value: '74' })).rejects.toThrow(/value/);
        await expect(store.createMeasurement({ ...base, date: '2999-01-01' })).rejects.toThrow(/future/);
        await expect(store.createMeasurement({ ...base, recordedAt: 'this morning' })).rejects.toThrow(/recordedAt/);
      });

      it('refuses anything that is not a day key', async () => {
        await expect(store.getDailyLog('yesterday')).rejects.toThrow();
        await expect(store.getDailyLog('2026-02-30')).rejects.toThrow();
      });

      it('returns every day in a range, oldest first, empty days included', async () => {
        // An unrecorded day is not a zero, and callers have to be able to
        // tell the difference: the health averages divide by recorded days.
        await store.updateDailyLog('2026-04-02', { habits: { habit_move: true } });
        const logs = await store.getDailyLogs('2026-04-01', '2026-04-03');

        expect(logs.map((log) => log.date)).toEqual(['2026-04-01', '2026-04-02', '2026-04-03']);
        expect(logs[0].meals).toEqual([]);
      });

      it('lists every day that holds a log, oldest first, so a reader can take the whole archive', async () => {
        // The seed holds days of its own; a day written later sorts among them.
        await store.updateDailyLog('2026-04-02', { habits: { habit_move: true } });
        await store.updateDailyLog('2026-03-30', { habits: { habit_move: true } });
        const days = await store.getLoggedDays();

        expect(days).toEqual([...days].sort());
        expect(days).toEqual(expect.arrayContaining(['2026-03-30', '2026-04-02']));
        expect(days.indexOf('2026-03-30')).toBeLessThan(days.indexOf('2026-04-02'));
        expect(await store.getDailyLogs(days[0], days[days.length - 1])).toHaveLength(
          (Date.parse(days[days.length - 1]) - Date.parse(days[0])) / 86_400_000 + 1
        );
      });

      it('rejects an unknown field in a patch', async () => {
        await expect(
          store.updateDailyLog('2026-04-02', { weather: 'good' })
        ).rejects.toThrow();
      });

      it('does not take the mood or the energy: each has its own setter', async () => {
        await expect(store.updateDailyLog('2026-04-02', { mood: 3 })).rejects.toThrow();
        await expect(store.updateDailyLog('2026-04-02', { energy: 3 })).rejects.toThrow();
        expect(await store.getLoggedDays()).not.toContain('2026-04-02');
      });

      it('does not take the time: it has its own setters', async () => {
        await expect(store.updateDailyLog('2026-04-02', { time: { work: 60 } })).rejects.toThrow();
        await expect(store.updateDailyLog('2026-04-02', { time: null })).rejects.toThrow();
        expect(await store.getLoggedDays()).not.toContain('2026-04-02');
      });
    });

    describe('the day\'s mood and energy', () => {
      it('reads back null for both on a day never written to', async () => {
        const log = await store.getDailyLog('2026-04-02');
        expect(log.mood).toBeNull();
        expect(log.energy).toBeNull();
        const [, next] = await store.getDailyLogs('2026-04-02', '2026-04-03');
        expect(next.mood).toBeNull();
        expect(next.energy).toBeNull();
      });

      it('reads a seeded day\'s mood, which was its rating, with energy unset', async () => {
        const log = await store.getDailyLog('2026-01-06');
        expect(log.mood).toBe(4);
        expect(log.energy).toBeNull();
        expect('rating' in log).toBe(false);
      });

      for (const [setter, field, other] of /** @type {const} */ ([
        ['setDayMood', 'mood', 'energy'],
        ['setDayEnergy', 'energy', 'mood'],
      ])) {
        /** @param {any} input */
        const set = (input) => /** @type {any} */ (store)[setter](input);

        describe(setter, () => {
          it('sets, changes and clears the ' + field + ' without touching the rest of the day', async () => {
            await store.logHabitValue({ date: '2026-04-02', habitId: 'habit_move', value: true });
            const before = await store.getDailyLog('2026-04-02');

            expect((await set({ date: '2026-04-02', [field]: 4 }))[field]).toBe(4);
            expect((await store.getDailyLog('2026-04-02'))[field]).toBe(4);
            await set({ date: '2026-04-02', [field]: 2 });
            expect((await store.getDailyLog('2026-04-02'))[field]).toBe(2);
            await set({ date: '2026-04-02', [field]: null });

            expect(await store.getDailyLog('2026-04-02')).toEqual({ ...before, [field]: null });
          });

          it('leaves the ' + other + ' as it was', async () => {
            await /** @type {any} */ (store)[other === 'mood' ? 'setDayMood' : 'setDayEnergy']({ date: '2026-04-02', [other]: 5 });
            await set({ date: '2026-04-02', [field]: 1 });
            const log = await store.getDailyLog('2026-04-02');
            expect(log[other]).toBe(5);
            expect(log[field]).toBe(1);
          });

          it('writes no event', async () => {
            const events = (await store.getEvents()).length;
            await set({ date: '2026-04-02', [field]: 3 });
            expect((await store.getEvents()).length).toBe(events);
          });

          it('refuses a future day, a value outside the scale and a non-integer, writing nothing', async () => {
            const tomorrow = shiftDayKey(today(), 1);
            for (const input of [
              { date: tomorrow, [field]: 3 },
              { date: '2026-04-02', [field]: limits.dayReadingMin - 1 },
              { date: '2026-04-02', [field]: limits.dayReadingMax + 1 },
              { date: '2026-04-02', [field]: 2.5 },
              { date: '2026-04-02', [field]: '3' },
              { date: '2026-04-02', [field]: undefined },
              { date: '2026-04-02', rating: 3 },
              { date: 'nope', [field]: 3 },
            ]) {
              await expect(set(input)).rejects.toThrow();
            }
            expect((await store.getDailyLog('2026-04-02'))[field]).toBeNull();
            expect((await store.getDailyLog(tomorrow))[field]).toBeNull();
            expect(await store.getLoggedDays()).not.toContain(tomorrow);
            expect(await store.getLoggedDays()).not.toContain('2026-04-02');
          });
        });
      }
    });

    describe('the day\'s time against areas', () => {
      const DAY = '2026-04-02';

      it('reads back null -- not declared -- on a day never written to', async () => {
        expect((await store.getDailyLog(DAY)).time).toBeNull();
        const [, next] = await store.getDailyLogs(DAY, '2026-04-03');
        expect(next.time).toBeNull();
      });

      it('reads a seeded day\'s time, a day declared with nothing, and null on a seeded day with no key', async () => {
        expect((await store.getDailyLog('2026-01-06')).time).toEqual({ work: 420, training: 60 });
        expect((await store.getDailyLog('2026-01-07')).time).toEqual({});
        expect((await store.getDailyLog('2026-01-04')).time).toBeNull();
      });

      describe('setDayTime', () => {
        it('sets one area\'s minutes, absolute: the same call twice never doubles them', async () => {
          const log = await store.setDayTime({ date: DAY, area: 'work', minutes: 90 });
          expect(log.time).toEqual({ work: 90 });
          await store.setDayTime({ date: DAY, area: 'work', minutes: 90 });
          expect((await store.getDailyLog(DAY)).time).toEqual({ work: 90 });
        });

        it('keeps the other areas and touches nothing else on the day', async () => {
          await store.logHabitValue({ date: DAY, habitId: 'habit_move', value: true });
          await store.setDayMood({ date: DAY, mood: 4 });
          const before = await store.getDailyLog(DAY);
          await store.setDayTime({ date: DAY, area: 'work', minutes: 240 });
          await store.setDayTime({ date: DAY, area: 'training', minutes: 60 });
          await store.setDayTime({ date: DAY, area: 'work', minutes: 180 });
          expect(await store.getDailyLog(DAY)).toEqual({ ...before, time: { work: 180, training: 60 } });
        });

        it('removes an area set to zero, leaving the day declared', async () => {
          await store.setDayTime({ date: DAY, area: 'refereeing', minutes: 30 });
          expect((await store.setDayTime({ date: DAY, area: 'refereeing', minutes: 0 })).time).toEqual({});
          expect((await store.getDailyLog(DAY)).time).toEqual({});
          // Zero on a day not declared declares it, with nothing.
          expect((await store.setDayTime({ date: '2026-04-03', area: 'work', minutes: 0 })).time).toEqual({});
        });

        it('takes the whole day on one area, and no more', async () => {
          const max = limits.timeAreaMaxMinutes;
          expect((await store.setDayTime({ date: DAY, area: 'refereeing', minutes: max })).time).toEqual({ refereeing: max });
          await expect(store.setDayTime({ date: DAY, area: 'refereeing', minutes: max + limits.timeStepMinutes })).rejects.toThrow();
        });

        it('writes no event', async () => {
          const events = (await store.getEvents()).length;
          await store.setDayTime({ date: DAY, area: 'projects', minutes: 60 });
          expect((await store.getEvents()).length).toBe(events);
        });

        it('refuses a future day, an unknown area and minutes off the step or out of range, writing nothing', async () => {
          const tomorrow = shiftDayKey(today(), 1);
          for (const input of [
            { date: tomorrow, area: 'work', minutes: 60 },
            { date: 'nope', area: 'work', minutes: 60 },
            { date: DAY, area: 'sleep', minutes: 60 },
            { date: DAY, area: undefined, minutes: 60 },
            { date: DAY, area: 'work', minutes: 45 },
            { date: DAY, area: 'work', minutes: -30 },
            { date: DAY, area: 'work', minutes: 1.5 },
            { date: DAY, area: 'work', minutes: '60' },
            { date: DAY, area: 'work', minutes: null },
            { date: DAY, area: 'work', minutes: limits.timeAreaMaxMinutes + limits.timeStepMinutes },
          ]) {
            await expect(store.setDayTime(/** @type {any} */ (input))).rejects.toThrow();
          }
          expect(await store.getLoggedDays()).not.toContain(tomorrow);
          expect(await store.getLoggedDays()).not.toContain(DAY);
        });
      });

      describe('declareNoTime', () => {
        it('declares a day not declared yet as one with nothing', async () => {
          expect((await store.declareNoTime({ date: DAY })).time).toEqual({});
          expect((await store.getDailyLog(DAY)).time).toEqual({});
        });

        it('never wipes minutes already declared', async () => {
          await store.setDayTime({ date: DAY, area: 'work', minutes: 120 });
          expect((await store.declareNoTime({ date: DAY })).time).toEqual({ work: 120 });
          expect((await store.getDailyLog(DAY)).time).toEqual({ work: 120 });
        });

        it('refuses a future day, writing nothing', async () => {
          const tomorrow = shiftDayKey(today(), 1);
          await expect(store.declareNoTime({ date: tomorrow })).rejects.toThrow();
          await expect(store.declareNoTime({ date: 'nope' })).rejects.toThrow();
          expect(await store.getLoggedDays()).not.toContain(tomorrow);
        });
      });

      describe('clearDayTime', () => {
        it('takes a declared day back to not declared, minutes and all, and nothing else', async () => {
          await store.setDayMood({ date: DAY, mood: 2 });
          await store.setDayTime({ date: DAY, area: 'work', minutes: 120 });
          expect((await store.clearDayTime({ date: DAY })).time).toBeNull();
          const log = await store.getDailyLog(DAY);
          expect(log.time).toBeNull();
          expect(log.mood).toBe(2);
          await store.declareNoTime({ date: DAY });
          await store.clearDayTime({ date: DAY });
          expect((await store.getDailyLog(DAY)).time).toBeNull();
        });

        it('refuses a future day', async () => {
          await expect(store.clearDayTime({ date: shiftDayKey(today(), 1) })).rejects.toThrow();
        });
      });
    });

    describe('logHabitValue', () => {
      it("writes one value into the day's habits record", async () => {
        const log = await store.logHabitValue({ date: '2026-04-02', habitId: 'habit_move', value: true });
        expect(log.habits).toEqual({ habit_move: true });
        expect((await store.getDailyLog('2026-04-02')).habits).toEqual({ habit_move: true });
      });

      it('merges alongside another habit already logged that day, never overwriting it', async () => {
        await store.logHabitValue({ date: '2026-04-02', habitId: 'habit_move', value: true });
        await store.logHabitValue({ date: '2026-04-02', habitId: 'habit_water', value: 3 });

        const log = await store.getDailyLog('2026-04-02');
        expect(log.habits).toEqual({ habit_move: true, habit_water: 3 });
      });

      it('survives two concurrent writes on two different habits', async () => {
        await Promise.all([
          store.logHabitValue({ date: '2026-04-02', habitId: 'habit_move', value: true }),
          store.logHabitValue({ date: '2026-04-02', habitId: 'habit_water', value: 5 }),
        ]);

        const log = await store.getDailyLog('2026-04-02');
        expect(log.habits).toEqual({ habit_move: true, habit_water: 5 });
      });

      it('rejects an unknown habit', async () => {
        await expect(
          store.logHabitValue({ date: '2026-04-02', habitId: 'habit_nope', value: true })
        ).rejects.toThrow();
      });

      it('rejects a wrong value type for the habit', async () => {
        await expect(
          store.logHabitValue(/** @type {any} */ ({ date: '2026-04-02', habitId: 'habit_move', value: 'yes' }))
        ).rejects.toThrow();
        await expect(
          store.logHabitValue({ date: '2026-04-02', habitId: 'habit_water', value: true })
        ).rejects.toThrow();
        await expect(
          store.logHabitValue({ date: '2026-04-02', habitId: 'habit_water', value: -1 })
        ).rejects.toThrow();
        await expect(
          store.logHabitValue({ date: '2026-04-02', habitId: 'habit_water', value: 1.5 })
        ).rejects.toThrow();
      });

      it('rejects a future day', async () => {
        const tomorrow = shiftDayKey(today(), 1);
        await expect(
          store.logHabitValue({ date: tomorrow, habitId: 'habit_move', value: true })
        ).rejects.toThrow();
      });

      it('accepts a tick on a day off -- it happened -- and fires habit.ticked as on any day', async () => {
        const dayOff = shiftDayKey(today(), -1);
        const scheduled = [1, 2, 3, 4, 5, 6, 7].filter((day) => day !== weekdayOf(dayOff));
        await store.updateProfile({
          habits: [
            {
              id: 'habit_gym', label: 'Gym', type: 'check',
              periods: [{ from: shiftDayKey(today(), -30), to: null, days: scheduled, target: null }],
            },
          ],
        });

        const log = await store.logHabitValue({ date: dayOff, habitId: 'habit_gym', value: true });
        expect(log.habits).toEqual({ habit_gym: true });
        const events = await store.getEvents({});
        expect(events.filter((event) => event.type === 'habit.ticked' && event.subject === 'habit_gym')).toHaveLength(1);
      });

      it('rejects a day the habit was not active', async () => {
        await expect(
          store.logHabitValue({ date: '2020-01-01', habitId: 'habit_move', value: true })
        ).rejects.toThrow();
      });

      it('records habit.ticked exactly on the transition to complete', async () => {
        await store.logHabitValue({ date: '2026-04-02', habitId: 'habit_water', value: 4 });
        await store.logHabitValue({ date: '2026-04-02', habitId: 'habit_water', value: 8 });
        await store.logHabitValue({ date: '2026-04-02', habitId: 'habit_water', value: 9 });
        await store.logHabitValue({ date: '2026-04-02', habitId: 'habit_water', value: 3 });

        const events = await store.getEvents({});
        const ticked = events.filter((event) => event.type === 'habit.ticked' && event.subject === 'habit_water');
        expect(ticked).toHaveLength(1);
      });
    });

    describe('a habit counted from a time area (ADR 0039)', () => {
      // The seed's Gym is a daily check counted from Training time.
      const DAY = '2026-04-02';

      it('creates a check counted from an area, and stores no key for one ticked by hand', async () => {
        const counted = await store.createHabit({ label: 'Run', type: 'check', target: null, countedFrom: 'training' });
        expect(counted.countedFrom).toBe('training');
        const byHand = await store.createHabit({ label: 'Stretch', type: 'check', target: null, countedFrom: null });
        expect('countedFrom' in byHand).toBe(false);
        const profile = await store.getProfile();
        expect(profile.habits.find((habit) => habit.id === counted.id)?.countedFrom).toBe('training');
      });

      it('refuses an area not in TIME_AREAS -- study included, part of Projects -- and a counter, writing nothing', async () => {
        const before = (await store.getProfile()).habits.length;
        for (const input of [
          { label: 'Run', type: 'check', target: null, countedFrom: 'study' },
          { label: 'Run', type: 'check', target: null, countedFrom: 'Training' },
          { label: 'Run', type: 'check', target: null, countedFrom: 3 },
          { label: 'Laps', type: 'counter', target: 4, countedFrom: 'training' },
        ]) {
          await expect(store.createHabit(/** @type {any} */ (input))).rejects.toThrow(/countedFrom/);
        }
        await expect(store.updateHabit('habit_water', { countedFrom: 'training' })).rejects.toThrow(/check habit only/);
        expect((await store.getProfile()).habits.length).toBe(before);
      });

      it('sets, changes and clears the area on a habit by a patch', async () => {
        expect((await store.updateHabit('habit_read', { countedFrom: 'projects' })).countedFrom).toBe('projects');
        expect((await store.updateHabit('habit_gym', { countedFrom: 'refereeing' })).countedFrom).toBe('refereeing');
        const cleared = await store.updateHabit('habit_gym', { countedFrom: null });
        expect('countedFrom' in cleared).toBe(false);
        // Ticked by hand again, it takes a tick.
        expect((await store.logHabitValue({ date: DAY, habitId: 'habit_gym', value: true })).habits.habit_gym).toBe(true);
      });

      it('refuses a tick, by hand or in a day\'s habits patch, with a sentence that says where its day comes from', async () => {
        const before = await store.getDailyLog(DAY);
        await expect(store.logHabitValue({ date: DAY, habitId: 'habit_gym', value: true })).rejects.toThrow(
          /Gym is counted from Training time/
        );
        await expect(store.updateDailyLog(DAY, { habits: { habit_gym: true } })).rejects.toThrow(/counted from Training time/);
        expect(await store.getDailyLog(DAY)).toEqual(before);
        // A patch that leaves it as it was is not a tick.
        await store.updateDailyLog(DAY, { habits: { habit_move: true } });
        expect((await store.getDailyLog(DAY)).habits).toEqual({ habit_move: true });
      });

      it('takes a reason on a day the time does not keep it, and drops it once the time does', async () => {
        await store.setHabitSkip({ date: DAY, habitId: 'habit_gym', reason: 'too-heavy' });
        await store.setDayTime({ date: DAY, area: 'work', minutes: 60 });
        expect((await store.getDailyLog(DAY)).skips).toEqual({ habit_gym: 'too-heavy' });

        const kept = await store.setDayTime({ date: DAY, area: 'training', minutes: 60 });
        expect(kept.skips).toEqual({});
        await expect(store.setHabitSkip({ date: DAY, habitId: 'habit_gym', reason: 'forgotten' })).rejects.toThrow(/kept/);
      });
    });

    describe('setHabitSkip (ADR 0037)', () => {
      // Thursday 2 April 2026. Every seeded habit is scheduled on it; deep
      // work is Monday to Friday, so Saturday the 4th is its day off.
      const DAY = '2026-04-02';
      const SATURDAY = '2026-04-04';

      it('reads back no reasons on a day never written to, and on a seeded day', async () => {
        expect((await store.getDailyLog(DAY)).skips).toEqual({});
        expect((await store.getDailyLog('2026-01-06')).skips).toEqual({});
        const [, next] = await store.getDailyLogs(DAY, '2026-04-03');
        expect(next.skips).toEqual({});
      });

      it('gives a scheduled habit not kept its reason, changes it and clears it, touching nothing else', async () => {
        await store.logHabitValue({ date: DAY, habitId: 'habit_water', value: 3 });
        await store.setDayMood({ date: DAY, mood: 4 });
        const before = await store.getDailyLog(DAY);

        expect((await store.setHabitSkip({ date: DAY, habitId: 'habit_move', reason: 'forgotten' })).skips)
          .toEqual({ habit_move: 'forgotten' });
        await store.setHabitSkip({ date: DAY, habitId: 'habit_water', reason: 'too-heavy' });
        await store.setHabitSkip({ date: DAY, habitId: 'habit_move', reason: 'paused' });
        expect((await store.getDailyLog(DAY)).skips).toEqual({ habit_move: 'paused', habit_water: 'too-heavy' });

        await store.setHabitSkip({ date: DAY, habitId: 'habit_move', reason: null });
        await store.setHabitSkip({ date: DAY, habitId: 'habit_water', reason: null });
        expect(await store.getDailyLog(DAY)).toEqual(before);
      });

      it('writes no event', async () => {
        const events = (await store.getEvents()).length;
        await store.setHabitSkip({ date: DAY, habitId: 'habit_read', reason: 'on-purpose' });
        expect((await store.getEvents()).length).toBe(events);
      });

      it('takes a reason for today', async () => {
        const log = await store.setHabitSkip({ date: today(), habitId: 'habit_move', reason: 'too-heavy' });
        expect(log.skips).toEqual({ habit_move: 'too-heavy' });
      });

      it('refuses a future day, an unknown habit or reason, a day the habit was not scheduled and a day it was kept, writing nothing', async () => {
        await store.logHabitValue({ date: DAY, habitId: 'habit_read', value: true });
        await store.logHabitValue({ date: DAY, habitId: 'habit_water', value: 8 });
        const tomorrow = shiftDayKey(today(), 1);
        for (const input of [
          { date: tomorrow, habitId: 'habit_move', reason: 'forgotten' },
          { date: 'nope', habitId: 'habit_move', reason: 'forgotten' },
          { date: DAY, habitId: 'habit_nope', reason: 'forgotten' },
          { date: DAY, habitId: 'habit_move', reason: 'tired' },
          { date: DAY, habitId: 'habit_move', reason: undefined },
          { date: DAY, habitId: 'habit_move', reason: 'Paused' },
          { date: SATURDAY, habitId: 'habit_deep_work', reason: 'forgotten' },
          { date: '2020-01-01', habitId: 'habit_move', reason: 'forgotten' },
          { date: DAY, habitId: 'habit_read', reason: 'forgotten' },
          { date: DAY, habitId: 'habit_water', reason: 'paused' },
        ]) {
          await expect(store.setHabitSkip(/** @type {any} */ (input))).rejects.toThrow();
        }
        expect((await store.getDailyLog(DAY)).skips).toEqual({});
        expect(await store.getLoggedDays()).not.toContain(tomorrow);
        expect(await store.getLoggedDays()).not.toContain(SATURDAY);
      });

      it('asks whether the habit was scheduled under the period that day had (ADR 0029)', async () => {
        // Every day until 1 March, then Mondays only: a Tuesday before the
        // change was scheduled, a Tuesday after it is a day off.
        await store.updateProfile({
          habits: [
            {
              id: 'habit_gym', label: 'Gym', type: 'check',
              periods: [
                { from: '2026-01-01', to: '2026-03-01', days: ALL_DAYS, target: null },
                { from: '2026-03-01', to: null, days: [1], target: null },
              ],
            },
          ],
        });
        await store.setHabitSkip({ date: '2026-02-24', habitId: 'habit_gym', reason: 'forgotten' });
        await expect(store.setHabitSkip({ date: '2026-03-03', habitId: 'habit_gym', reason: 'forgotten' })).rejects.toThrow(/scheduled/);
        await store.setHabitSkip({ date: '2026-03-02', habitId: 'habit_gym', reason: 'paused' });
      });

      it('clears a reason whatever the day became since, so a stale one can always go', async () => {
        await store.setHabitSkip({ date: DAY, habitId: 'habit_move', reason: 'forgotten' });
        await store.updateHabit('habit_move', { archived: true });
        expect((await store.setHabitSkip({ date: DAY, habitId: 'habit_move', reason: null })).skips).toEqual({});
      });

      it('is cleared by logHabitValue the moment the day becomes complete, and kept while it is not', async () => {
        await store.setHabitSkip({ date: DAY, habitId: 'habit_water', reason: 'too-heavy' });
        await store.logHabitValue({ date: DAY, habitId: 'habit_water', value: 5 });
        expect((await store.getDailyLog(DAY)).skips).toEqual({ habit_water: 'too-heavy' });
        const log = await store.logHabitValue({ date: DAY, habitId: 'habit_water', value: 8 });
        expect(log.skips).toEqual({});
        expect((await store.getDailyLog(DAY)).skips).toEqual({});

        await store.setHabitSkip({ date: DAY, habitId: 'habit_move', reason: 'paused' });
        await store.logHabitValue({ date: DAY, habitId: 'habit_move', value: true });
        expect((await store.getDailyLog(DAY)).skips).toEqual({});
      });

      it('is cleared by updateDailyLog when its habits make the day complete, and not taken by it', async () => {
        await store.setHabitSkip({ date: DAY, habitId: 'habit_move', reason: 'forgotten' });
        await store.setHabitSkip({ date: DAY, habitId: 'habit_read', reason: 'forgotten' });
        await store.updateDailyLog(DAY, { habits: { habit_move: true, habit_read: false } });
        expect((await store.getDailyLog(DAY)).skips).toEqual({ habit_read: 'forgotten' });
        await expect(store.updateDailyLog(DAY, { skips: {} })).rejects.toThrow();
      });

      it('keeps a habit\'s reasons when it is archived, as its values are kept', async () => {
        await store.logHabitValue({ date: DAY, habitId: 'habit_read', value: true });
        await store.setHabitSkip({ date: DAY, habitId: 'habit_move', reason: 'too-heavy' });
        await store.updateHabit('habit_move', { archived: true });
        const log = await store.getDailyLog(DAY);
        expect(log.skips).toEqual({ habit_move: 'too-heavy' });
        expect(log.habits).toEqual({ habit_read: true });
      });

      it('survives a concurrent value on another habit', async () => {
        await Promise.all([
          store.setHabitSkip({ date: DAY, habitId: 'habit_move', reason: 'forgotten' }),
          store.logHabitValue({ date: DAY, habitId: 'habit_water', value: 4 }),
        ]);
        const log = await store.getDailyLog(DAY);
        expect(log.skips).toEqual({ habit_move: 'forgotten' });
        expect(log.habits).toEqual({ habit_water: 4 });
      });
    });

    describe('finance', () => {
      it('keeps money as integers in minor units', async () => {
        const [account] = await store.getAccounts();

        // Floating point and money do not belong in the same file. A cent is
        // an integer, and anything else is rejected at the boundary.
        await expect(
          store.recordObservation({
            accountId: account.id, kind: 'balance', amount: 1240.55, date: '2026-04-02',
          })
        ).rejects.toThrow();
      });

      it('records an observation against a real account', async () => {
        const [account] = await store.getAccounts();
        const observation = await store.recordObservation({
          accountId: account.id, kind: 'balance', amount: 1300000, date: '2026-04-02',
        });

        expect(observation.amount).toBe(1300000);
        await expect(
          store.recordObservation({
            accountId: 'account_nope', kind: 'balance', amount: 1, date: '2026-04-02',
          })
        ).rejects.toThrow();
      });

      it('records a liability as the positive amount owed and refuses a negative one', async () => {
        const liability = (await store.getAccounts()).find((account) => account.kind === 'liability');
        if (liability === undefined) throw new Error('the seed has no liability account');

        // A sign typo must not turn a debt into an asset.
        await expect(
          store.recordObservation({ accountId: liability.id, kind: 'balance', amount: -500000, date: '2026-04-02' })
        ).rejects.toThrow(/positive amount owed/);
        const owed = await store.recordObservation({
          accountId: liability.id, kind: 'balance', amount: 500000, date: '2026-04-02',
        });
        expect(owed.amount).toBe(500000);
      });

      it('keeps every amount in EUR and refuses any other currency', async () => {
        // Until exchange rates exist, euros and dollars must never be added
        // as if they were the same.
        await expect(store.createAccount({ name: 'US brokerage', kind: 'investment', currency: 'USD' })).rejects.toThrow(
          /currency/
        );
        const account = await store.createAccount({ name: 'Wallet', kind: 'cash' });
        expect(account.currency).toBe('EUR');
        await expect(
          store.recordObservation({ accountId: account.id, kind: 'balance', amount: 100, date: '2026-04-02', currency: 'USD' })
        ).rejects.toThrow(/currency/);
        await expect(store.updateAccount(account.id, { currency: 'USD' })).rejects.toThrow(/currency/);
      });

      it('archives an account on a day, and restores it', async () => {
        const account = await store.createAccount({ name: 'Old loan', kind: 'liability' });

        const archived = await store.updateAccount(account.id, { archived: true });
        expect(archived.archivedOn).toBe(today());
        // Asking again changes nothing: the day it was closed stays.
        expect((await store.updateAccount(account.id, { archived: true })).archivedOn).toBe(today());

        expect((await store.updateAccount(account.id, { archived: false })).archivedOn).toBeNull();
        await expect(store.updateAccount(account.id, { archivedOn: '2026-01-01' })).rejects.toThrow();
      });

      it('corrects a balance, keeping the sign rule', async () => {
        const liability = await store.createAccount({ name: 'Loan', kind: 'liability' });
        const balance = await store.recordObservation({
          accountId: liability.id, kind: 'balance', amount: 500000, date: '2026-04-02',
        });

        const corrected = await store.updateObservation(balance.id, { amount: 450000, date: '2026-04-01' });
        expect(corrected).toMatchObject({ amount: 450000, date: '2026-04-01', accountId: liability.id });

        await expect(store.updateObservation(balance.id, { amount: -1 })).rejects.toThrow(/positive amount owed/);
        await expect(store.updateObservation(balance.id, { accountId: 'account_seed_current' })).rejects.toThrow();
        await expect(store.updateObservation(balance.id, { currency: 'USD' })).rejects.toThrow();
        expect((await store.getObservations({ accountId: liability.id }))[0].amount).toBe(450000);
      });

      it('deletes a balance and the links to it', async () => {
        const [account] = await store.getAccounts();
        const balance = await store.recordObservation({
          accountId: account.id, kind: 'balance', amount: 1, date: '2026-04-02',
        });
        const [task] = await store.getTasks();
        await store.createLink({ from: task.id, to: balance.id, rel: 'about' });

        await store.deleteObservation(balance.id);

        expect((await store.getObservations({})).some((row) => row.id === balance.id)).toBe(false);
        expect(await store.getLinks({ to: balance.id })).toEqual([]);
        await expect(store.deleteObservation(balance.id)).rejects.toThrow();
      });

      it('deletes an account with its balances and links', async () => {
        const account = await store.createAccount({ name: 'Mistake', kind: 'cash' });
        await store.recordObservation({ accountId: account.id, kind: 'balance', amount: 1, date: '2026-04-02' });
        const [task] = await store.getTasks();
        await store.createLink({ from: task.id, to: account.id, rel: 'about' });

        await store.deleteAccount(account.id);

        expect(await store.getAccount(account.id)).toBeNull();
        expect(await store.getObservations({ accountId: account.id })).toEqual([]);
        expect(await store.getLinks({ to: account.id })).toEqual([]);
      });

      it('refuses to delete an account that transactions belong to', async () => {
        // A transaction is money that moved; deleting its account would
        // leave it pointing at nothing. Archive it instead.
        const [transaction] = await store.getTransactions();

        await expect(store.deleteAccount(transaction.accountId)).rejects.toThrow(/archive/);
        expect(await store.getAccount(transaction.accountId)).not.toBeNull();
      });

      it('refuses to delete a synced account, which the next sync would create again, and still archives it', async () => {
        const synced = await store.createAccount({
          name: 'Test World ETF', kind: 'investment', valuation: 'units', origin: { source: 'scalable', externalId: 'XX0000000001' },
        });

        await expect(store.deleteAccount(synced.id)).rejects.toThrow(/synced.*archive/);
        expect(await store.getAccount(synced.id)).not.toBeNull();
        await store.updateAccount(synced.id, { archived: true });
        expect((await store.getAccount(synced.id))?.archivedOn).not.toBeNull();
      });

      it('lets an investment choose its valuation and every other kind be valued by balance', async () => {
        const etf = await store.createAccount({ name: 'ETF', kind: 'investment', valuation: 'units' });
        const pension = await store.createAccount({ name: 'Pension', kind: 'investment' });
        expect(etf.valuation).toBe('units');
        expect(pension.valuation).toBe('balance');

        await expect(store.createAccount({ name: 'Wallet', kind: 'cash', valuation: 'units' })).rejects.toThrow(/only an investment/);
        await expect(store.createAccount({ name: 'Gold', kind: 'investment', valuation: 'ounces' })).rejects.toThrow();
      });

      it('fixes the valuation once the account has data', async () => {
        const fresh = await store.createAccount({ name: 'ETF', kind: 'investment', valuation: 'units' });
        expect((await store.updateAccount(fresh.id, { valuation: 'balance' })).valuation).toBe('balance');

        const used = await store.createAccount({ name: 'Pension', kind: 'investment' });
        await store.recordObservation({ accountId: used.id, kind: 'balance', amount: 100, date: '2026-04-02' });
        await expect(store.updateAccount(used.id, { valuation: 'units' })).rejects.toThrow(/valuation/);

        const traded = await store.createAccount({ name: 'ETF 2', kind: 'investment', valuation: 'units' });
        await store.createTrade({ accountId: traded.id, date: '2026-04-02', direction: 'buy', units: 100000000, price: 100 });
        await expect(store.updateAccount(traded.id, { valuation: 'balance' })).rejects.toThrow(/valuation/);
      });

      it('fixes the kind once the account has data, so a sign never changes meaning', async () => {
        // An overdraft of a cash account, turned into a debt, would be a
        // negative debt -- counted as money you have.
        const current = await store.createAccount({ name: 'Current', kind: 'cash' });
        await store.recordObservation({ accountId: current.id, kind: 'balance', amount: -50000, date: '2026-04-02' });
        await expect(store.updateAccount(current.id, { kind: 'liability' })).rejects.toThrow(/kind/);

        const fresh = await store.createAccount({ name: 'Loan', kind: 'cash' });
        expect((await store.updateAccount(fresh.id, { kind: 'liability' })).kind).toBe('liability');
      });

      it('records a buy and a sell on a holding, in integer units and cents', async () => {
        const etf = await store.createAccount({ name: 'ETF', kind: 'investment', valuation: 'units' });

        const buy = await store.createTrade({
          accountId: etf.id, date: '2026-04-02', direction: 'buy', units: 1050000000, price: 10450, fee: 100,
        });
        await store.createTrade({ accountId: etf.id, date: '2026-05-02', direction: 'sell', units: 50000000, price: 11000 });

        expect(buy).toMatchObject({ units: 1050000000, price: 10450, fee: 100, currency: 'EUR', source: 'user' });
        const trades = await store.getTrades({ accountId: etf.id });
        expect(trades.map((t) => [t.direction, t.fee])).toEqual([['buy', 100], ['sell', 0]]);

        for (const bad of [
          { units: 1.5 }, { units: 0 }, { price: 10.5 }, { price: -1 }, { fee: -1 }, { direction: 'short' },
          { currency: 'USD' }, { date: '2026-02-30' },
        ]) {
          await expect(
            store.createTrade({ accountId: etf.id, date: '2026-06-02', direction: 'buy', units: 1, price: 1, ...bad })
          ).rejects.toThrow();
        }
      });

      it('never gives an account two answers to what it is worth', async () => {
        const etf = await store.createAccount({ name: 'ETF', kind: 'investment', valuation: 'units' });
        const [cash] = await store.getAccounts();

        await expect(
          store.recordObservation({ accountId: etf.id, kind: 'balance', amount: 100, date: '2026-04-02' })
        ).rejects.toThrow(/units/);
        await expect(
          store.createTrade({ accountId: cash.id, date: '2026-04-02', direction: 'buy', units: 1, price: 1 })
        ).rejects.toThrow(/units/);
      });

      it('refuses a sell that would take the units below zero on any day', async () => {
        const etf = await store.createAccount({ name: 'ETF', kind: 'investment', valuation: 'units' });
        await store.createTrade({ accountId: etf.id, date: '2026-04-02', direction: 'buy', units: 1000, price: 1 });

        await expect(
          store.createTrade({ accountId: etf.id, date: '2026-05-02', direction: 'sell', units: 1001, price: 1 })
        ).rejects.toThrow(/below zero/);
        // Before the buy there was nothing to sell.
        await expect(
          store.createTrade({ accountId: etf.id, date: '2026-04-01', direction: 'sell', units: 1, price: 1 })
        ).rejects.toThrow(/below zero/);
        expect(await store.getTrades({ accountId: etf.id })).toHaveLength(1);
      });

      it('deletes a holding with its trades and prices', async () => {
        const etf = await store.createAccount({ name: 'ETF', kind: 'investment', valuation: 'units' });
        await store.createTrade({ accountId: etf.id, date: '2026-04-02', direction: 'buy', units: 1000, price: 1 });
        await store.recordPrice({ accountId: etf.id, date: '2026-05-02', price: 2 });

        await store.deleteAccount(etf.id);

        expect(await store.getTrades({ accountId: etf.id })).toEqual([]);
        expect(await store.getPrices({ accountId: etf.id })).toEqual([]);
      });

      it('records a price on a holding, one per day', async () => {
        const etf = await store.createAccount({ name: 'ETF', kind: 'investment', valuation: 'units' });

        const first = await store.recordPrice({ accountId: etf.id, date: '2026-05-02', price: 11500 });
        const again = await store.recordPrice({ accountId: etf.id, date: '2026-05-02', price: 11600 });

        expect(first).toMatchObject({ price: 11500, currency: 'EUR', source: 'user' });
        // A second price for the same day corrects it rather than adding one.
        expect(again.id).toBe(first.id);
        expect((await store.getPrices({ accountId: etf.id })).map((p) => p.price)).toEqual([11600]);

        const [cash] = await store.getAccounts();
        await expect(store.recordPrice({ accountId: cash.id, date: '2026-05-02', price: 1 })).rejects.toThrow(/units/);
        for (const bad of [{ price: 1.5 }, { price: -1 }, { currency: 'USD' }, { date: '2026-02-30' }]) {
          await expect(store.recordPrice({ accountId: etf.id, date: '2026-05-03', price: 1, ...bad })).rejects.toThrow();
        }
      });

      it('corrects and deletes a price', async () => {
        const etf = await store.createAccount({ name: 'ETF', kind: 'investment', valuation: 'units' });
        const price = await store.recordPrice({ accountId: etf.id, date: '2026-05-02', price: 11500 });

        expect(await store.updatePrice(price.id, { price: 11400, date: '2026-05-01' })).toMatchObject({
          price: 11400, date: '2026-05-01',
        });
        await expect(store.updatePrice(price.id, { accountId: 'account_seed_current' })).rejects.toThrow();

        await store.deletePrice(price.id);
        expect(await store.getPrices({ accountId: etf.id })).toEqual([]);
      });

      it('refuses moving a price onto a day that already has one', async () => {
        const etf = await store.createAccount({ name: 'ETF', kind: 'investment', valuation: 'units' });
        await store.recordPrice({ accountId: etf.id, date: '2026-05-01', price: 1 });
        const other = await store.recordPrice({ accountId: etf.id, date: '2026-05-02', price: 2 });

        await expect(store.updatePrice(other.id, { date: '2026-05-01' })).rejects.toThrow(/already/);
      });

      it('corrects and deletes a trade, never leaving the units below zero', async () => {
        const etf = await store.createAccount({ name: 'ETF', kind: 'investment', valuation: 'units' });
        const buy = await store.createTrade({ accountId: etf.id, date: '2026-04-02', direction: 'buy', units: 1000, price: 1 });
        const sell = await store.createTrade({ accountId: etf.id, date: '2026-05-02', direction: 'sell', units: 600, price: 2 });

        expect(await store.updateTrade(sell.id, { units: 500, fee: 10 })).toMatchObject({ units: 500, fee: 10 });

        // The later sell depends on the buy: reducing it, moving it after the
        // sell, or deleting it would leave the holding below zero.
        await expect(store.updateTrade(buy.id, { units: 400 })).rejects.toThrow(/below zero/);
        await expect(store.updateTrade(buy.id, { date: '2026-06-01' })).rejects.toThrow(/below zero/);
        await expect(store.deleteTrade(buy.id)).rejects.toThrow(/below zero/);
        await expect(store.updateTrade(buy.id, { accountId: 'account_seed_current' })).rejects.toThrow();

        await store.deleteTrade(sell.id);
        await store.deleteTrade(buy.id);
        expect(await store.getTrades({ accountId: etf.id })).toEqual([]);
      });

      describe('trades and prices from a source (ADR 0031)', () => {
        const ISIN = 'XX0000000001';

        /** A synced holding: found by its origin, valued by units. */
        const syncedHolding = () =>
          store.createAccount({
            name: 'Test World ETF', kind: 'investment', valuation: 'units', origin: { source: 'scalable', externalId: ISIN },
          });

        /** @param {string} accountId @param {Record<string, unknown>} [extra] */
        const brokerBuy = (accountId, extra = {}) => ({
          accountId, date: '2026-04-02', direction: 'buy', units: 150000000, price: 10000, fee: 100,
          origin: { source: 'scalable', externalId: 'order-1' }, ...extra,
        });

        it('lists upsertTradeByOrigin and upsertSyncedPrice in the contract', () => {
          expect(ADAPTER_METHODS).toContain('upsertTradeByOrigin');
          expect(ADAPTER_METHODS).toContain('upsertSyncedPrice');
        });

        it('gives a hand-made trade an origin of null', async () => {
          const etf = await store.createAccount({ name: 'ETF', kind: 'investment', valuation: 'units' });
          const trade = await store.createTrade({ accountId: etf.id, date: '2026-04-02', direction: 'buy', units: 1000, price: 1 });
          expect(trade.origin).toBeNull();
        });

        it('creates a trade the first time and updates the same one the second, never a second trade', async () => {
          const etf = await syncedHolding();
          const first = await store.upsertTradeByOrigin(brokerBuy(etf.id));
          const second = await store.upsertTradeByOrigin(brokerBuy(etf.id, { units: 160000000, price: 10100, fee: 0, date: '2026-04-03' }));

          expect(second.id).toBe(first.id);
          expect(await store.getTrades({ accountId: etf.id })).toEqual([
            expect.objectContaining({ date: '2026-04-03', units: 160000000, price: 10100, fee: 0, direction: 'buy' }),
          ]);
          expect(second.origin).toMatchObject({ source: 'scalable', externalId: 'order-1' });
        });

        it('matches on source and externalId together', async () => {
          const etf = await syncedHolding();
          await store.upsertTradeByOrigin(brokerBuy(etf.id));
          await store.upsertTradeByOrigin(brokerBuy(etf.id, { origin: { source: 'degiro', externalId: 'order-1' } }));
          await store.upsertTradeByOrigin(brokerBuy(etf.id, { origin: { source: 'scalable', externalId: 'order-2' } }));

          expect(await store.getTrades({ accountId: etf.id })).toHaveLength(3);
        });

        it('lets the source overwrite every field of a synced trade', async () => {
          const etf = await syncedHolding();
          await store.upsertTradeByOrigin(brokerBuy(etf.id));
          await store.upsertTradeByOrigin(brokerBuy(etf.id, { units: 50000000, price: 9000, fee: 5, date: '2026-04-09' }));

          expect(await store.getTrades({ accountId: etf.id })).toEqual([
            expect.objectContaining({ date: '2026-04-09', direction: 'buy', price: 9000, fee: 5, units: 50000000 }),
          ]);
        });

        describe('replaceSyncedTrades: a source\'s whole set for one holding', () => {
          /** @param {string} id @param {Record<string, unknown>} [extra] */
          const row = (id, extra = {}) => ({ externalId: id, date: '2026-04-02', direction: 'buy', units: 100000000, price: 10000, fee: 0, ...extra });

          it('lists replaceSyncedTrades in the contract', () => {
            expect(ADAPTER_METHODS).toContain('replaceSyncedTrades');
          });

          it('creates, then changes nothing on a second identical run, syncedAt included', async () => {
            const etf = await syncedHolding();
            const set = { accountId: etf.id, source: 'scalable', trades: [row('a'), row('b', { date: '2026-05-02' })] };
            expect(await store.replaceSyncedTrades(set)).toEqual({ created: 2, updated: 0, removed: 0, unchanged: 0 });
            const before = await store.getTrades({ accountId: etf.id });
            expect(await store.replaceSyncedTrades(set)).toEqual({ created: 0, updated: 0, removed: 0, unchanged: 2 });
            expect(await store.getTrades({ accountId: etf.id })).toEqual(before);
          });

          it('judges once after the whole set: a sell listed before its buy is fine', async () => {
            const etf = await syncedHolding();
            await store.replaceSyncedTrades({
              accountId: etf.id, source: 'scalable',
              trades: [row('sell', { direction: 'sell', date: '2026-04-10', units: 100000000 }), row('buy', { date: '2026-04-02' })],
            });
            expect(await store.getTrades({ accountId: etf.id })).toHaveLength(2);
          });

          it('refuses a set that goes below zero on any day and writes nothing', async () => {
            const etf = await syncedHolding();
            await store.replaceSyncedTrades({ accountId: etf.id, source: 'scalable', trades: [row('a')] });
            await expect(
              store.replaceSyncedTrades({ accountId: etf.id, source: 'scalable', trades: [row('a'), row('s', { direction: 'sell', units: 200000000, date: '2026-04-03' })] })
            ).rejects.toThrow(/below zero/);
            expect(await store.getTrades({ accountId: etf.id })).toHaveLength(1);
          });

          it('removes a synced trade the source no longer lists, and updates a changed one', async () => {
            const etf = await syncedHolding();
            await store.replaceSyncedTrades({ accountId: etf.id, source: 'scalable', trades: [row('a'), row('b', { date: '2026-05-02' })] });
            const result = await store.replaceSyncedTrades({ accountId: etf.id, source: 'scalable', trades: [row('a', { price: 10100 })] });
            expect(result).toEqual({ created: 0, updated: 1, removed: 1, unchanged: 0 });
            expect(await store.getTrades({ accountId: etf.id })).toEqual([expect.objectContaining({ price: 10100 })]);
          });

          it('leaves another source\'s trades on the holding alone', async () => {
            const etf = await syncedHolding();
            await store.upsertTradeByOrigin(brokerBuy(etf.id, { origin: { source: 'degiro', externalId: 'd1' }, date: '2026-01-02' }));
            await store.replaceSyncedTrades({ accountId: etf.id, source: 'scalable', trades: [row('a')] });
            await store.replaceSyncedTrades({ accountId: etf.id, source: 'scalable', trades: [] });
            expect(await store.getTrades({ accountId: etf.id })).toEqual([
              expect.objectContaining({ origin: expect.objectContaining({ source: 'degiro' }) }),
            ]);
          });

          it('refuses an account with no origin', async () => {
            const hand = await store.createAccount({ name: 'Hand ETF', kind: 'investment', valuation: 'units' });
            await expect(store.replaceSyncedTrades({ accountId: hand.id, source: 'scalable', trades: [row('a')] })).rejects.toThrow(/not synced/);
          });
        });

        describe('setSyncedAccountArchivedOn: a synced holding archived on a given day', () => {
          it('lists it in the contract', () => {
            expect(ADAPTER_METHODS).toContain('setSyncedAccountArchivedOn');
          });

          it('archives on the day given, moves it, and restores with null', async () => {
            const etf = await syncedHolding();
            await store.replaceSyncedTrades({ accountId: etf.id, source: 'scalable', trades: [{ externalId: 'a', date: '2026-04-02', direction: 'buy', units: 100000000, price: 100, fee: 0 }] });
            expect((await store.setSyncedAccountArchivedOn(etf.id, '2026-04-10')).archivedOn).toBe('2026-04-10');
            expect((await store.setSyncedAccountArchivedOn(etf.id, '2026-04-12')).archivedOn).toBe('2026-04-12');
            expect((await store.setSyncedAccountArchivedOn(etf.id, null)).archivedOn).toBeNull();
          });

          it('refuses an account with no origin, a bad day, and a day before a trade on it', async () => {
            const hand = await store.createAccount({ name: 'Hand ETF', kind: 'investment', valuation: 'units' });
            await expect(store.setSyncedAccountArchivedOn(hand.id, '2026-04-10')).rejects.toThrow(/not synced/);
            const etf = await syncedHolding();
            await store.replaceSyncedTrades({ accountId: etf.id, source: 'scalable', trades: [{ externalId: 'a', date: '2026-04-02', direction: 'buy', units: 100000000, price: 100, fee: 0 }] });
            await expect(store.setSyncedAccountArchivedOn(etf.id, 'tomorrow')).rejects.toThrow();
            await expect(store.setSyncedAccountArchivedOn(etf.id, '2026-04-01')).rejects.toThrow(/2026-04-02/);
            expect((await store.getAccount(etf.id))?.archivedOn).toBeNull();
          });
        });

        it('needs an origin, and a holding valued by units', async () => {
          const etf = await syncedHolding();
          await expect(store.upsertTradeByOrigin(brokerBuy(etf.id, { origin: null }))).rejects.toThrow(/origin/);
          const cash = await store.createAccount({ name: 'Wallet', kind: 'cash' });
          await expect(store.upsertTradeByOrigin(brokerBuy(cash.id))).rejects.toThrow(/units/);
        });

        it('refuses an upsert that leaves the holding below zero units on any day, and writes nothing', async () => {
          const etf = await syncedHolding();
          await store.upsertTradeByOrigin(brokerBuy(etf.id));
          const sell = (/** @type {Record<string, unknown>} */ extra) =>
            brokerBuy(etf.id, { direction: 'sell', date: '2026-05-01', units: 100000000, origin: { source: 'scalable', externalId: 'order-2' }, ...extra });

          await expect(store.upsertTradeByOrigin(sell({ units: 150000001 }))).rejects.toThrow(/below zero/);
          await expect(store.upsertTradeByOrigin(sell({ date: '2026-04-01' }))).rejects.toThrow(/below zero/);
          expect(await store.getTrades({ accountId: etf.id })).toHaveLength(1);

          await store.upsertTradeByOrigin(sell({}));
          // Moving the buy to after the sell, by the source, would strand the sell.
          await expect(store.upsertTradeByOrigin(brokerBuy(etf.id, { date: '2026-06-01' }))).rejects.toThrow(/below zero/);
          expect((await store.getTrades({ accountId: etf.id })).find((t) => t.direction === 'buy')?.date).toBe('2026-04-02');
        });

        it('refuses to correct or delete a trade of a synced account, with a reason', async () => {
          const etf = await syncedHolding();
          const trade = await store.upsertTradeByOrigin(brokerBuy(etf.id));

          await expect(store.updateTrade(trade.id, { units: 1 })).rejects.toThrow(/scalable/);
          await expect(store.deleteTrade(trade.id)).rejects.toThrow(/synced/);
          expect(await store.getTrades({ accountId: etf.id })).toEqual([expect.objectContaining({ units: 150000000 })]);
        });

        it('refuses to type, correct or delete a price of a synced account', async () => {
          const etf = await syncedHolding();
          await expect(store.recordPrice({ accountId: etf.id, date: '2026-04-02', price: 1 })).rejects.toThrow(/scalable/);

          const price = await store.upsertSyncedPrice({ accountId: etf.id, date: '2026-04-30', price: 10500 });
          await expect(store.updatePrice(price.id, { price: 1 })).rejects.toThrow(/synced/);
          await expect(store.deletePrice(price.id)).rejects.toThrow(/synced/);
          expect(await store.getPrices({ accountId: etf.id })).toEqual([expect.objectContaining({ price: 10500 })]);
        });

        it('lets the sync write a price, one per holding per day', async () => {
          const etf = await syncedHolding();
          const first = await store.upsertSyncedPrice({ accountId: etf.id, date: '2026-04-30', price: 10500 });
          const again = await store.upsertSyncedPrice({ accountId: etf.id, date: '2026-04-30', price: 10600 });

          expect(again.id).toBe(first.id);
          expect(await store.getPrices({ accountId: etf.id })).toEqual([expect.objectContaining({ price: 10600, source: 'integration' })]);
        });

        it('refuses the sync price on a hand-made account', async () => {
          const etf = await store.createAccount({ name: 'ETF', kind: 'investment', valuation: 'units' });
          await expect(store.upsertSyncedPrice({ accountId: etf.id, date: '2026-04-30', price: 1 })).rejects.toThrow(/synced/);
        });

        describe('a synced cash account\'s balances', () => {
          const syncedCash = () =>
            store.createAccount({ name: 'Broker cash', kind: 'cash', origin: { source: 'scalable', externalId: 'pf-1', syncedAt: '2026-04-30T08:00:00.000Z', sourceUpdatedAt: null } });

          it('lists upsertSyncedBalance in the contract', () => {
            expect(ADAPTER_METHODS).toContain('upsertSyncedBalance');
          });

          it('refuses to type, correct or delete a balance by hand', async () => {
            const cash = await syncedCash();
            await expect(store.recordObservation({ accountId: cash.id, amount: 100, date: '2026-04-30' })).rejects.toThrow(/scalable/);

            const balance = await store.upsertSyncedBalance({ accountId: cash.id, date: '2026-04-30', amount: 12345 });
            await expect(store.updateObservation(balance.id, { amount: 1 })).rejects.toThrow(/synced/);
            await expect(store.deleteObservation(balance.id)).rejects.toThrow(/synced/);
            expect(await store.getObservations({ accountId: cash.id })).toEqual([expect.objectContaining({ amount: 12345 })]);
          });

          it('lets the sync write one balance per day, corrected in place, and a zero is kept', async () => {
            const cash = await syncedCash();
            const first = await store.upsertSyncedBalance({ accountId: cash.id, date: '2026-04-30', amount: 12345 });
            const again = await store.upsertSyncedBalance({ accountId: cash.id, date: '2026-04-30', amount: 0 });
            await store.upsertSyncedBalance({ accountId: cash.id, date: '2026-05-01', amount: 50 });

            expect(again.id).toBe(first.id);
            expect(await store.getObservations({ accountId: cash.id })).toEqual([
              expect.objectContaining({ date: '2026-04-30', amount: 0, kind: 'balance', source: 'integration' }),
              expect.objectContaining({ date: '2026-05-01', amount: 50 }),
            ]);
          });

          it('refuses the sync balance on a hand-made account', async () => {
            const wallet = await store.createAccount({ name: 'Wallet', kind: 'cash' });
            await expect(store.upsertSyncedBalance({ accountId: wallet.id, date: '2026-04-30', amount: 1 })).rejects.toThrow(/not synced/);
          });
        });

        it('refuses a hand-typed trade on a synced account', async () => {
          const etf = await syncedHolding();
          await expect(
            store.createTrade({ accountId: etf.id, date: '2026-04-02', direction: 'buy', units: 1000, price: 1 })
          ).rejects.toThrow(/synced from scalable/);
          expect(await store.getTrades({ accountId: etf.id })).toEqual([]);
        });

        describe('a demo origin does not make an account synced', () => {
          const demoOrigin = { source: 'demo', externalId: 'sample', syncedAt: '2026-04-30T08:00:00.000Z', sourceUpdatedAt: null };

          it('lets the user type trades, prices and balances there', async () => {
            const etf = await store.createAccount({ name: 'Demo ETF', kind: 'investment', valuation: 'units', origin: demoOrigin });
            const trade = await store.createTrade({ accountId: etf.id, date: '2026-04-02', direction: 'buy', units: 1000, price: 1 });
            await store.recordPrice({ accountId: etf.id, date: '2026-04-03', price: 2 });
            await store.updateTrade(trade.id, { units: 2000 });
            const cash = await store.createAccount({ name: 'Demo cash', kind: 'cash', origin: demoOrigin });
            await store.recordObservation({ accountId: cash.id, amount: 100, date: '2026-04-30' });
          });

          it('refuses the sync-only writers there, as on any hand-made account', async () => {
            const etf = await store.createAccount({ name: 'Demo ETF 2', kind: 'investment', valuation: 'units', origin: demoOrigin });
            const cash = await store.createAccount({ name: 'Demo cash 2', kind: 'cash', origin: demoOrigin });
            await expect(store.upsertSyncedPrice({ accountId: etf.id, date: '2026-04-30', price: 1 })).rejects.toThrow(/not synced/);
            await expect(store.upsertSyncedBalance({ accountId: cash.id, date: '2026-04-30', amount: 1 })).rejects.toThrow(/not synced/);
            await expect(store.upsertTradeByOrigin(brokerBuy(etf.id))).rejects.toThrow(/not synced/);
          });
        });

        it('rejects an origin whose source is not in the vocabulary', async () => {
          await expect(
            store.createAccount({ name: 'X', kind: 'cash', origin: { source: 'made-up', externalId: 'a' } })
          ).rejects.toThrow(/origin.source/);
        });

        it('changes nothing on a hand-made account', async () => {
          const etf = await store.createAccount({ name: 'ETF', kind: 'investment', valuation: 'units' });
          const trade = await store.createTrade({ accountId: etf.id, date: '2026-04-02', direction: 'buy', units: 1000, price: 1 });
          const price = await store.recordPrice({ accountId: etf.id, date: '2026-04-03', price: 2 });

          expect((await store.updateTrade(trade.id, { units: 2000 })).units).toBe(2000);
          expect((await store.updatePrice(price.id, { price: 3 })).price).toBe(3);
          await store.deletePrice(price.id);
          await store.deleteTrade(trade.id);
        });
      });

      it('records an overdraft as a negative cash balance', async () => {
        const cash = (await store.getAccounts()).find((account) => account.kind === 'cash');
        if (cash === undefined) throw new Error('the seed has no cash account');

        const overdraft = await store.recordObservation({
          accountId: cash.id, kind: 'balance', amount: -50000, date: '2026-04-02',
        });
        expect(overdraft.amount).toBe(-50000);
      });

      describe('transactions (ADR 0023)', () => {
        /** Two fresh cash accounts, so nothing depends on the seed's. */
        async function twoAccounts() {
          const current = await store.createAccount({ name: 'Current', kind: 'cash' });
          const savings = await store.createAccount({ name: 'Savings', kind: 'cash' });
          return { current, savings };
        }

        it('records a signed amount from the account\'s side, with notCounted false and no tags', async () => {
          const { current } = await twoAccounts();

          const spent = await store.createTransaction({ date: '2026-04-02', amount: -1840, accountId: current.id });

          expect(spent.amount).toBe(-1840);
          expect(spent.counterAccountId).toBeNull();
          expect(spent.notCounted).toBe(false);
          expect(spent.tags).toEqual([]);
          expect('kind' in spent).toBe(false);
        });

        it('records a transfer as a transaction with a counter account', async () => {
          const { current, savings } = await twoAccounts();

          const moved = await store.createTransaction({
            date: '2026-04-02', amount: -100000, accountId: current.id, counterAccountId: savings.id,
          });

          expect((await store.getTransactions()).find((t) => t.id === moved.id)?.counterAccountId).toBe(savings.id);
        });

        it('keeps notCounted and tags, tags trimmed, lowercased and each once', async () => {
          const { current } = await twoAccounts();

          const kept = await store.createTransaction({
            date: '2026-04-02', amount: 5000, accountId: current.id, notCounted: true, tags: ['Gift ', 'gift', 'family'],
          });

          expect(kept.notCounted).toBe(true);
          expect(kept.tags).toEqual(['gift', 'family']);
        });

        it.each([
          ['a zero amount', { amount: 0 }, /zero/],
          ['an amount that is not whole cents', { amount: 18.4 }, /integer/],
          ['a currency other than EUR', { currency: 'USD' }, /currency/],
          ['a notCounted that is not a boolean', { notCounted: 'yes' }, /notCounted/],
          ['a blank tag', { tags: ['  '] }, /tags/],
          ['a description that is not text', { description: 42 }, /description/],
        ])('refuses %s', async (_label, fields, reason) => {
          const { current } = await twoAccounts();

          await expect(
            store.createTransaction({ date: '2026-04-02', amount: -500, accountId: current.id, ...fields })
          ).rejects.toThrow(reason);
        });

        describe('the months a movement is counted over (ADR 0052)', () => {
          it('records none by default, so it counts in the month of its date', async () => {
            const { current } = await twoAccounts();

            expect((await store.createTransaction({ date: '2026-04-02', amount: 5000, accountId: current.id })).countedOver).toBeNull();
          });

          it('sets a range of months, keeps the date, and clears it back to none', async () => {
            const { current } = await twoAccounts();
            const pay = await store.createTransaction({ date: '2026-04-02', amount: 300000, accountId: current.id });

            const spread = await store.updateTransaction(pay.id, { countedOver: { from: '2026-02', to: '2026-04' } });
            expect(spread.countedOver).toEqual({ from: '2026-02', to: '2026-04' });
            expect(spread.date).toBe('2026-04-02');
            expect((await store.getTransaction(pay.id))?.countedOver).toEqual({ from: '2026-02', to: '2026-04' });

            expect((await store.updateTransaction(pay.id, { countedOver: null })).countedOver).toBeNull();
          });

          it('takes one month, and the longest range the limit allows, across a year', async () => {
            const { current } = await twoAccounts();
            const pay = await store.createTransaction({
              date: '2026-04-02', amount: 300000, accountId: current.id, countedOver: { from: '2026-03', to: '2026-03' },
            });
            expect(pay.countedOver).toEqual({ from: '2026-03', to: '2026-03' });

            const longest = limits.financeCountedOverMaxMonths;
            const to = shiftMonth('2026-01', longest - 1);
            expect((await store.updateTransaction(pay.id, { countedOver: { from: '2026-01', to } })).countedOver).toEqual({ from: '2026-01', to });
          });

          it.each([
            ['a month that is not a month', { from: '2026-13', to: '2026-12' }, /countedOver/],
            ['a day instead of a month', { from: '2026-01-01', to: '2026-02' }, /countedOver/],
            ['from after to', { from: '2026-05', to: '2026-04' }, /after/],
            ['a span longer than the limit', { from: '2024-01', to: '2026-01' }, /months/],
            ['a field it does not know', { from: '2026-01', to: '2026-02', every: 'month' }, /countedOver/],
            ['something that is not a range', '2026-01', /countedOver/],
          ])('refuses %s, on the way in and in a correction', async (_label, countedOver, reason) => {
            const { current } = await twoAccounts();

            await expect(
              store.createTransaction({ date: '2026-04-02', amount: -500, accountId: current.id, countedOver })
            ).rejects.toThrow(reason);
            const kept = await store.createTransaction({ date: '2026-04-02', amount: -500, accountId: current.id });
            await expect(store.updateTransaction(kept.id, { countedOver })).rejects.toThrow(reason);
            expect((await store.getTransaction(kept.id))?.countedOver).toBeNull();
          });

          it('is yours: a re-import keeps it', async () => {
            const { current } = await twoAccounts();
            const origin = { source: 'sheet', externalId: 'ROW-52', syncedAt: '2026-04-02T00:00:00.000Z' };
            const imported = await store.createTransaction({ date: '2026-04-02', amount: 300000, accountId: current.id, origin });
            await store.updateTransaction(imported.id, { countedOver: { from: '2026-02', to: '2026-04' } });

            await store.upsertTransactionByOrigin({
              date: '2026-04-03', amount: 310000, accountId: current.id, origin, countedOver: null,
            });

            const stored = await store.getTransaction(imported.id);
            expect(stored?.countedOver).toEqual({ from: '2026-02', to: '2026-04' });
            expect(stored?.amount).toBe(310000);
          });
        });

        it('makes one transaction when the same movement is upserted twice at once', async () => {
          const current = await store.createAccount({ name: 'Twice', kind: 'cash' });
          const origin = { source: 'statement', externalId: 'row-twice', syncedAt: '2026-04-02T00:00:00.000Z' };
          const input = { date: '2026-04-02', amount: -1200, accountId: current.id, origin };
          const [first, second] = await Promise.all([store.upsertTransactionByOrigin(input), store.upsertTransactionByOrigin(input)]);
          expect(second.id).toBe(first.id);
          expect((await store.getTransactions()).filter((transaction) => transaction.origin?.externalId === 'row-twice')).toHaveLength(1);
        });

        it('refuses a transfer from an account to itself', async () => {
          const { current } = await twoAccounts();

          await expect(
            store.createTransaction({ date: '2026-04-02', amount: -500, accountId: current.id, counterAccountId: current.id })
          ).rejects.toThrow(/itself/);
        });

        it('refuses a counter account that does not exist', async () => {
          const { current } = await twoAccounts();

          await expect(
            store.createTransaction({ date: '2026-04-02', amount: -500, accountId: current.id, counterAccountId: 'account_nowhere' })
          ).rejects.toThrow(/account/);
        });

        it('refuses a category on a transfer: money that did not leave you is not spending', async () => {
          const { current, savings } = await twoAccounts();

          await expect(
            store.createTransaction({
              date: '2026-04-02', amount: -500, accountId: current.id, counterAccountId: savings.id, categoryId: 'cat_rent',
            })
          ).rejects.toThrow(/transfer/);
        });

        it('refuses a transaction dated after either account was archived, and allows the day itself', async () => {
          const { current, savings } = await twoAccounts();
          await store.updateAccount(savings.id, { archived: true });
          const archivedOn = today();

          await expect(
            store.createTransaction({ date: shiftDayKey(archivedOn, 1), amount: -500, accountId: savings.id })
          ).rejects.toThrow(/archived/);
          await expect(
            store.createTransaction({
              date: shiftDayKey(archivedOn, 1), amount: -500, accountId: current.id, counterAccountId: savings.id,
            })
          ).rejects.toThrow(/archived/);
          // Closing an account moves its last money out on the day it closes.
          await store.createTransaction({ date: archivedOn, amount: -500, accountId: savings.id, counterAccountId: current.id });
        });

        it('refuses archiving an account that has money moving after today', async () => {
          // Archiving records today; a transaction dated later would then be
          // money moving on a closed account, the thing the store refuses.
          const { current, savings } = await twoAccounts();
          await store.createTransaction({
            date: shiftDayKey(today(), 3), amount: -500, accountId: current.id, counterAccountId: savings.id,
          });

          await expect(store.updateAccount(savings.id, { archived: true })).rejects.toThrow(/after/);
          expect((await store.getAccount(savings.id))?.archivedOn).toBeNull();
        });

        it('fixes the kind and the valuation of an account once money has moved on it', async () => {
          // A liability's movements count the other way, and a holding
          // ignores them: either change would rewrite the account's past.
          const { current, savings } = await twoAccounts();
          await store.createTransaction({ date: '2026-04-02', amount: -500, accountId: current.id, counterAccountId: savings.id });

          await expect(store.updateAccount(current.id, { kind: 'liability' })).rejects.toThrow(/fixed/);
          await expect(store.updateAccount(savings.id, { kind: 'asset' })).rejects.toThrow(/fixed/);
          const investment = await store.createAccount({ name: 'Fund', kind: 'investment' });
          await store.createTransaction({ date: '2026-04-02', amount: 500, accountId: investment.id });
          await expect(store.updateAccount(investment.id, { valuation: 'units' })).rejects.toThrow(/fixed/);
        });

        it('turns a movement into a transfer by its counter account, clearing its category', async () => {
          const { current, savings } = await twoAccounts();
          const spent = await store.createTransaction({
            date: '2026-04-02', amount: -100000, accountId: current.id, categoryId: 'cat_rent',
          });

          const moved = await store.updateTransaction(spent.id, { counterAccountId: savings.id });

          expect(moved.counterAccountId).toBe(savings.id);
          expect(moved.categoryId).toBeNull();
        });

        it.each([
          ['a category onto a transfer', { categoryId: 'cat_rent' }, /transfer/],
          ['a zero amount', { amount: 0 }, /zero/],
          ['the account as its own counter account', { accountId: 'SAVINGS' }, /itself/],
          ['an unknown field', { verified: true }, /verified/],
        ])('refuses patching %s', async (_label, fields, reason) => {
          const { current, savings } = await twoAccounts();
          const moved = await store.createTransaction({
            date: '2026-04-02', amount: -500, accountId: current.id, counterAccountId: savings.id,
          });
          const patch = Object.fromEntries(
            Object.entries(fields).map(([key, value]) => [key, value === 'SAVINGS' ? savings.id : value])
          );

          await expect(store.updateTransaction(moved.id, patch)).rejects.toThrow(reason);
          expect((await store.getTransactions()).find((t) => t.id === moved.id)).toEqual(moved);
        });

        it('refuses patching a date after its account was archived', async () => {
          const { current } = await twoAccounts();
          const spent = await store.createTransaction({ date: today(), amount: -500, accountId: current.id });
          await store.updateAccount(current.id, { archived: true });

          await expect(
            store.updateTransaction(spent.id, { date: shiftDayKey(today(), 1) })
          ).rejects.toThrow(/archived/);
        });

        it('upserts an imported transaction without touching what you own', async () => {
          const { current, savings } = await twoAccounts();
          const origin = { source: 'sheet', externalId: 'ROW-42', syncedAt: '2026-04-02T00:00:00.000Z' };
          const imported = await store.createTransaction({
            date: '2026-04-02', amount: -4500, accountId: current.id, description: 'CAFE LISBOA', origin, source: 'integration',
          });
          const [task] = await store.getTasks();
          await store.createLink({ from: task.id, to: imported.id, rel: 'about' });
          // You classify it by hand inside PersonalOS.
          await store.updateTransaction(imported.id, {
            categoryId: 'cat_eating_out', note: 'with Marta', notCounted: true, tags: ['work'],
          });

          // Tomorrow the import runs again with a corrected amount.
          const reimported = await store.upsertTransactionByOrigin({
            date: '2026-04-03', amount: -4700, accountId: current.id, description: 'CAFE LISBOA LDA', origin,
            // A source that sends what it does not own is ignored on these.
            categoryId: null, note: '', notCounted: false, tags: [], counterAccountId: savings.id,
          });

          expect(reimported.id).toBe(imported.id);
          expect(reimported.amount).toBe(-4700);
          expect(reimported.date).toBe('2026-04-03');
          expect(reimported.description).toBe('CAFE LISBOA LDA');
          // THIS is the assertion the whole two-zone design exists for.
          const stored = (await store.getTransactions()).find((t) => t.id === imported.id);
          expect(stored).toMatchObject({
            categoryId: 'cat_eating_out', note: 'with Marta', notCounted: true, tags: ['work'], counterAccountId: null,
          });
          expect(await store.getLinks({ to: imported.id })).toHaveLength(1);
          expect((await store.getTransactions()).filter((t) => t.origin?.externalId === 'ROW-42')).toHaveLength(1);
        });

        it('upserts without touching a counter account you chose', async () => {
          const { current, savings } = await twoAccounts();
          const origin = { source: 'sheet', externalId: 'ROW-43', syncedAt: '2026-04-02T00:00:00.000Z' };
          const imported = await store.createTransaction({ date: '2026-04-02', amount: -100000, accountId: current.id, origin });
          await store.updateTransaction(imported.id, { counterAccountId: savings.id });

          await store.upsertTransactionByOrigin({ date: '2026-04-02', amount: -90000, accountId: current.id, origin });

          const stored = (await store.getTransactions()).find((t) => t.id === imported.id);
          expect(stored?.counterAccountId).toBe(savings.id);
          expect(stored?.amount).toBe(-90000);
        });

        it('refuses an upsert that would make a transfer from an account to itself', async () => {
          const { current, savings } = await twoAccounts();
          const origin = { source: 'sheet', externalId: 'ROW-44', syncedAt: '2026-04-02T00:00:00.000Z' };
          const imported = await store.createTransaction({
            date: '2026-04-02', amount: -100000, accountId: current.id, counterAccountId: savings.id, origin,
          });

          await expect(
            store.upsertTransactionByOrigin({ date: '2026-04-02', amount: -100000, accountId: savings.id, origin })
          ).rejects.toThrow(/itself/);
          expect((await store.getTransactions()).find((t) => t.id === imported.id)?.accountId).toBe(current.id);
        });

        describe('a refund paired with its purchase (ADR 0055)', () => {
          /** @param {string} from @param {string} to */
          const pair = (from, to) => store.createLink({ from, to, rel: 'refund_of' });

          async function bought() {
            const { current, savings } = await twoAccounts();
            const purchase = await store.createTransaction({ date: '2026-04-02', amount: -4197, accountId: current.id, categoryId: 'cat_groceries' });
            return { current, savings, purchase };
          }

          it('pairs money in with money out before it, on another cash account too, once', async () => {
            const { savings, purchase } = await bought();
            const refund = await store.createTransaction({ date: '2026-04-09', amount: 262, accountId: savings.id });

            const first = await pair(refund.id, purchase.id);
            const again = await pair(refund.id, purchase.id);

            expect(again.id).toBe(first.id);
            expect(await store.getLinks({ from: refund.id, rel: 'refund_of' })).toEqual([first]);
            expect(first).toMatchObject({ to: purchase.id, confidence: null, source: 'user' });
          });

          it('lets a purchase have several refunds up to what it cost, and refuses one more', async () => {
            const { current, purchase } = await bought();
            const first = await store.createTransaction({ date: '2026-04-05', amount: 4000, accountId: current.id });
            const second = await store.createTransaction({ date: '2026-04-06', amount: 197, accountId: current.id });
            const third = await store.createTransaction({ date: '2026-04-07', amount: 1, accountId: current.id });
            await pair(first.id, purchase.id);
            await pair(second.id, purchase.id);

            await expect(pair(third.id, purchase.id)).rejects.toThrow(/more than it cost: 41\.98 back of 41\.97/);
            expect(await store.getLinks({ to: purchase.id, rel: 'refund_of' })).toHaveLength(2);
          });

          it('refuses a refund already paired with another purchase', async () => {
            const { current, purchase } = await bought();
            const other = await store.createTransaction({ date: '2026-04-03', amount: -1000, accountId: current.id });
            const refund = await store.createTransaction({ date: '2026-04-09', amount: 500, accountId: current.id });
            await pair(refund.id, purchase.id);

            await expect(pair(refund.id, other.id)).rejects.toThrow(/already the refund/);
          });

          it('refuses the wrong directions, a transfer, a refund before its purchase or off a cash account, and what is not a movement', async () => {
            const { current, savings, purchase } = await bought();
            const card = await store.createAccount({ name: 'Card', kind: 'liability' });
            const moneyOut = await store.createTransaction({ date: '2026-04-09', amount: -100, accountId: current.id });
            const moved = await store.createTransaction({ date: '2026-04-09', amount: 100, accountId: current.id, counterAccountId: savings.id });
            const early = await store.createTransaction({ date: '2026-04-01', amount: 100, accountId: current.id });
            const onCard = await store.createTransaction({ date: '2026-04-09', amount: 100, accountId: card.id });
            const moneyIn = await store.createTransaction({ date: '2026-04-08', amount: 50, accountId: current.id });
            const refund = await store.createTransaction({ date: '2026-04-09', amount: 100, accountId: current.id });

            await expect(pair(moneyOut.id, purchase.id)).rejects.toThrow(/money in/);
            await expect(pair(refund.id, refund.id)).rejects.toThrow(/itself/);
            await expect(pair(refund.id, moneyIn.id)).rejects.toThrow(/money out/);
            await expect(pair(moved.id, purchase.id)).rejects.toThrow(/transfer/);
            await expect(pair(early.id, purchase.id)).rejects.toThrow(/before its purchase/);
            await expect(pair(onCard.id, purchase.id)).rejects.toThrow(/cash account/);
            await expect(pair(refund.id, current.id)).rejects.toThrow(/transaction/);
            await expect(pair(refund.id, 'transaction_nowhere')).rejects.toThrow(/no transaction/);
            expect(await store.getLinks({ to: purchase.id, rel: 'refund_of' })).toEqual([]);
            expect(await store.getLinks({ from: refund.id, rel: 'refund_of' })).toEqual([]);
          });

          it('refuses a correction of either end that would break the pair, and allows any other', async () => {
            const { savings, purchase, current } = await bought();
            const refund = await store.createTransaction({ date: '2026-04-09', amount: 4000, accountId: current.id });
            await pair(refund.id, purchase.id);

            await expect(store.updateTransaction(refund.id, { amount: -4000 })).rejects.toThrow(/paired as a refund.*unpair it first/);
            await expect(store.updateTransaction(refund.id, { counterAccountId: savings.id })).rejects.toThrow(/transfer/);
            await expect(store.updateTransaction(refund.id, { date: '2026-04-01' })).rejects.toThrow(/before its purchase/);
            await expect(store.updateTransaction(purchase.id, { amount: -3999 })).rejects.toThrow(/has a refund paired with it.*more than it cost/);
            await expect(store.updateTransaction(purchase.id, { counterAccountId: savings.id })).rejects.toThrow(/transfer/);
            expect((await store.getTransaction(refund.id))?.amount).toBe(4000);

            await store.updateTransaction(refund.id, { categoryId: 'cat_eating_out', note: 'returned', accountId: savings.id });
            await store.updateTransaction(purchase.id, { amount: -5000, notCounted: true });
            expect(await store.getLinks({ from: refund.id, rel: 'refund_of' })).toHaveLength(1);
          });

          it('goes with either end when it is deleted', async () => {
            const { current, purchase } = await bought();
            const refund = await store.createTransaction({ date: '2026-04-09', amount: 100, accountId: current.id });
            const other = await store.createTransaction({ date: '2026-04-10', amount: 100, accountId: current.id });
            await pair(refund.id, purchase.id);
            await pair(other.id, purchase.id);

            await store.deleteTransaction(refund.id);
            expect(await store.getLinks({ to: purchase.id, rel: 'refund_of' })).toHaveLength(1);
            expect(await store.getLinks({ from: refund.id })).toEqual([]);
            await store.deleteTransaction(purchase.id);
            expect(await store.getLinks({ from: other.id })).toEqual([]);
          });

          it('is yours: a re-import of either end keeps it, and one that would break it is refused', async () => {
            const { current, purchase } = await bought();
            const origin = { source: 'statement', externalId: 'acct:id:REF-1', syncedAt: '2026-04-09T00:00:00.000Z' };
            const refund = await store.createTransaction({ date: '2026-04-09', amount: 262, accountId: current.id, description: 'Refund', origin });
            await pair(refund.id, purchase.id);

            await store.upsertTransactionByOrigin({ date: '2026-04-10', amount: 300, accountId: current.id, description: 'Refund, booked', origin });
            expect(await store.getLinks({ from: refund.id, rel: 'refund_of' })).toHaveLength(1);
            expect((await store.getTransaction(refund.id))?.amount).toBe(300);

            await expect(
              store.upsertTransactionByOrigin({ date: '2026-04-10', amount: 5000, accountId: current.id, description: 'Refund', origin })
            ).rejects.toThrow(/more than it cost/);
            expect((await store.getTransaction(refund.id))?.amount).toBe(300);
          });
        });
      });
      describe('the default account (ADR 0026)', () => {
        it('sets an open account valued by balance, and clears it', async () => {
          const current = await store.createAccount({ name: 'Current', kind: 'cash' });

          await store.updateProfile({ defaultAccountId: current.id });
          expect((await store.getProfile()).defaultAccountId).toBe(current.id);

          await store.updateProfile({ defaultAccountId: null });
          expect((await store.getProfile()).defaultAccountId).toBeNull();
        });

        it.each([
          ['an account that does not exist', async () => 'account_nowhere', /account/],
          ['an account valued by units', async () => (await store.createAccount({ name: 'ETF', kind: 'investment', valuation: 'units' })).id, /balance/],
          [
            'an archived account',
            async () => {
              const closed = await store.createAccount({ name: 'Closed', kind: 'cash' });
              await store.updateAccount(closed.id, { archived: true });
              return closed.id;
            },
            /archived/,
          ],
        ])('refuses %s', async (_label, make, reason) => {
          const id = await make();

          await expect(store.updateProfile({ defaultAccountId: id })).rejects.toThrow(reason);
          expect((await store.getProfile()).defaultAccountId).toBeNull();
        });

        it.each([
          ['archived', async (/** @type {string} */ id) => store.updateAccount(id, { archived: true })],
          ['deleted', async (/** @type {string} */ id) => store.deleteAccount(id)],
          ['revalued by units', async (/** @type {string} */ id) => store.updateAccount(id, { valuation: 'units' })],
        ])('is cleared when its account is %s', async (_label, change) => {
          const fund = await store.createAccount({ name: 'Fund', kind: 'investment' });
          await store.updateProfile({ defaultAccountId: fund.id });

          await change(fund.id);

          expect((await store.getProfile()).defaultAccountId).toBeNull();
        });
      });

      describe('the target savings rate (ADR 0045)', () => {
        it('sets a whole percent and clears it', async () => {
          await store.updateProfile({ financeSavingsTarget: 20 });
          expect((await store.getProfile()).financeSavingsTarget).toBe(20);

          await store.updateProfile({ financeSavingsTarget: 1 });
          await store.updateProfile({ financeSavingsTarget: 99 });
          expect((await store.getProfile()).financeSavingsTarget).toBe(99);

          await store.updateProfile({ financeSavingsTarget: null });
          expect((await store.getProfile()).financeSavingsTarget).toBeNull();
        });

        it.each([
          ['zero', 0],
          ['a hundred', 100],
          ['a negative percent', -5],
          ['a fraction', 20.5],
          ['a ratio instead of a percent', 0.2],
          ['a string', '20'],
          ['not a number', Number.NaN],
        ])('refuses %s, changing nothing', async (_label, value) => {
          await store.updateProfile({ financeSavingsTarget: 30 });

          await expect(store.updateProfile({ financeSavingsTarget: /** @type {any} */ (value) })).rejects.toThrow(/financeSavingsTarget/);
          expect((await store.getProfile()).financeSavingsTarget).toBe(30);
        });
      });

      describe('finance categories (#136)', () => {
        /** @param {string} id */
        const category = async (id) => (await store.getProfile()).financeCategories.find((c) => c.id === id);

        it('adds a top-level category with its kind, and a subcategory that takes its parent\'s', async () => {
          const sport = await store.createFinanceCategory({ name: 'Sport', kind: 'expense' });
          const gym = await store.createFinanceCategory({ name: 'Gym', parentId: sport.id, fixedCost: true });

          expect(await category(sport.id)).toMatchObject({ name: 'Sport', kind: 'expense', parentId: null, fixedCost: false, archived: false });
          // The kind lives on the parent only: a child can never disagree with it.
          expect(await category(gym.id)).toMatchObject({ name: 'Gym', kind: null, parentId: sport.id, fixedCost: true });
        });

        it.each([
          ['a blank name', { name: ' ', kind: 'expense' }, /name/],
          ['a top-level category with no kind', { name: 'Misc' }, /kind/],
          ['a kind outside the vocabulary', { name: 'Misc', kind: 'transfer' }, /kind/],
          ['a parent that does not exist', { name: 'Misc', parentId: 'cat_nowhere' }, /category/],
        ])('refuses %s', async (_label, input, reason) => {
          await expect(store.createFinanceCategory(input)).rejects.toThrow(reason);
        });

        it('refuses a third level: a subcategory cannot have children', async () => {
          const sport = await store.createFinanceCategory({ name: 'Sport', kind: 'expense' });
          const gym = await store.createFinanceCategory({ name: 'Gym', parentId: sport.id });

          await expect(store.createFinanceCategory({ name: 'Classes', parentId: gym.id })).rejects.toThrow(/level/);
          const other = await store.createFinanceCategory({ name: 'Other', kind: 'expense' });
          await expect(store.updateFinanceCategory(other.id, { parentId: gym.id })).rejects.toThrow(/level/);
        });

        it('refuses making a parent that has children into a subcategory', async () => {
          const sport = await store.createFinanceCategory({ name: 'Sport', kind: 'expense' });
          await store.createFinanceCategory({ name: 'Gym', parentId: sport.id });

          await expect(store.updateFinanceCategory(sport.id, { parentId: 'cat_groceries' })).rejects.toThrow(/subcategories/);
        });

        it('moves a subcategory under another parent of the same kind, and refuses one of the other kind', async () => {
          const sport = await store.createFinanceCategory({ name: 'Sport', kind: 'expense' });
          const leisure = await store.createFinanceCategory({ name: 'Leisure', kind: 'expense' });
          const gym = await store.createFinanceCategory({ name: 'Gym', parentId: leisure.id });

          await store.updateFinanceCategory(gym.id, { parentId: sport.id });
          expect((await category(gym.id))?.parentId).toBe(sport.id);

          await expect(store.updateFinanceCategory(gym.id, { parentId: 'cat_consulting' })).rejects.toThrow(/kind/);
          expect((await category(gym.id))?.parentId).toBe(sport.id);
        });

        it('moves an unused top-level category under a parent of its kind, where it takes the parent\'s', async () => {
          const extras = await store.createFinanceCategory({ name: 'Extras', kind: 'expense' });

          await store.updateFinanceCategory(extras.id, { parentId: 'cat_groceries' });

          expect(await category(extras.id)).toMatchObject({ parentId: 'cat_groceries', kind: null });
        });

        it('changes the kind of an unused category, and refuses it once it or a subcategory is in use', async () => {
          const misc = await store.createFinanceCategory({ name: 'Misc', kind: 'expense' });
          const child = await store.createFinanceCategory({ name: 'Child', parentId: misc.id });
          await store.updateFinanceCategory(misc.id, { kind: 'income' });
          expect((await category(misc.id))?.kind).toBe('income');

          const [account] = await store.getAccounts();
          await store.createTransaction({ date: '2026-04-02', amount: 500, accountId: account.id, categoryId: child.id });
          await expect(store.updateFinanceCategory(misc.id, { kind: 'expense' })).rejects.toThrow(/in use/);
        });

        it('refuses a kind on a subcategory', async () => {
          await expect(store.updateFinanceCategory('cat_rent', { kind: 'income' })).rejects.toThrow(/parent/);
        });

        it('renames, sets fixed cost, archives and restores', async () => {
          await store.updateFinanceCategory('cat_groceries', { name: 'Food shopping', fixedCost: true });
          await store.updateFinanceCategory('cat_groceries', { archived: true });
          expect(await category('cat_groceries')).toMatchObject({ name: 'Food shopping', fixedCost: true, archived: true });

          await store.updateFinanceCategory('cat_groceries', { archived: false });
          expect((await category('cat_groceries'))?.archived).toBe(false);
        });

        it('deletes an unused category with its subcategories, and refuses one in use', async () => {
          const sport = await store.createFinanceCategory({ name: 'Sport', kind: 'expense' });
          const gym = await store.createFinanceCategory({ name: 'Gym', parentId: sport.id });
          await store.deleteFinanceCategory(sport.id);
          expect(await category(sport.id)).toBeUndefined();
          expect(await category(gym.id)).toBeUndefined();

          // The seed files groceries on transactions.
          await expect(store.deleteFinanceCategory('cat_groceries')).rejects.toThrow(/in use/);
          expect(await category('cat_groceries')).toBeDefined();
        });

        it('refuses a transaction on a category that does not exist', async () => {
          const [account] = await store.getAccounts();

          await expect(
            store.createTransaction({ date: '2026-04-02', amount: -500, accountId: account.id, categoryId: 'cat_nowhere' })
          ).rejects.toThrow(/category/);
        });

        it('refuses an unknown field in a category patch, and categories in a profile patch', async () => {
          await expect(store.updateFinanceCategory('cat_rent', { colour: 'red' })).rejects.toThrow(/colour/);
          await expect(store.updateProfile({ financeCategories: [] })).rejects.toThrow(/financeCategories/);
        });
      });

      it('rejects an unknown field in an account patch', async () => {
        const [account] = await store.getAccounts();

        await expect(
          store.updateAccount(account.id, { interestRate: 0.02 })
        ).rejects.toThrow();
      });

      it('keeps one snapshot per day', async () => {
        await store.recordSnapshot({ date: '2026-04-02', netWorth: 100000 });
        await store.recordSnapshot({ date: '2026-04-02', netWorth: 110000 });

        const forThatDay = (await store.getSnapshots()).filter(
          (snapshot) => snapshot.date === '2026-04-02'
        );
        // A second run the same day corrects the point; it does not add a
        // second one to the series.
        expect(forThatDay).toHaveLength(1);
        expect(forThatDay[0].netWorth).toBe(110000);
      });
    });

    describe('sync state', () => {
      it('creates on first write and updates afterwards', async () => {
        await store.updateSyncState('scalable', { status: 'error', error: 'no credentials' });
        await store.updateSyncState('scalable', { status: 'ok', error: '', itemCount: 12 });

        const states = await store.getSyncStates();
        const scalable = states.find((state) => state.integration === 'scalable');
        expect(scalable?.status).toBe('ok');
        expect(scalable?.itemCount).toBe(12);
      });

      it('rejects an unknown field in a patch', async () => {
        await expect(
          store.updateSyncState('scalable', { note: 'hi' })
        ).rejects.toThrow();
      });
    });

    describe('concurrent writes', () => {
      it('keeps all three when three writes start at the same moment', async () => {
        // Two overlapping requests in one process is not exotic: the capture
        // bar saving while a card refreshes does exactly this. A
        // read-modify-write with no serialisation keeps only the last one.
        const before = await store.getTasks();

        await Promise.all([
          store.createTask({ title: 'First at once' }),
          store.createTask({ title: 'Second at once' }),
          store.createTask({ title: 'Third at once' }),
        ]);

        const after = await store.getTasks();
        expect(after).toHaveLength(before.length + 3);
        expect(after.map((task) => task.title)).toEqual(
          expect.arrayContaining(['First at once', 'Second at once', 'Third at once'])
        );
      });

      it('does not lose a capture to a write in another collection', async () => {
        // Capture never fails is the promise the whole system rests on, and
        // the write it races is usually not another capture.
        await Promise.all([
          store.createCapture({ text: 'Ring the dentist' }),
          store.createTask({ title: 'Ring the dentist' }),
        ]);

        const captures = await store.getCaptures();
        const tasks = await store.getTasks();
        expect(captures.some((capture) => capture.text === 'Ring the dentist')).toBe(true);
        expect(tasks.some((task) => task.title === 'Ring the dentist')).toBe(true);
      });
    });

    describe('a capture sent twice', () => {
      it('keeps the first when the same origin and clientId arrive again, and says so', async () => {
        const first = await store.createCaptureOnce({ text: 'paid 4 euro for coffee', origin: 'shortcut', clientId: 'c-1' });
        const again = await store.createCaptureOnce({ text: 'paid 4 euro for coffee', origin: 'shortcut', clientId: 'c-1' });

        expect(first.created).toBe(true);
        expect(again.created).toBe(false);
        expect(again.capture.id).toBe(first.capture.id);
        expect((await store.getCaptures()).filter((c) => c.clientId === 'c-1')).toHaveLength(1);
      });

      it('keeps one when two resends start before either finishes', async () => {
        const results = await Promise.all([
          store.createCaptureOnce({ text: 'overlap sentence', origin: 'shortcut', clientId: 'c-2' }),
          store.createCaptureOnce({ text: 'overlap sentence', origin: 'shortcut', clientId: 'c-2' }),
        ]);

        expect(results.map((r) => r.created).sort()).toEqual([false, true]);
        expect(results[0].capture.id).toBe(results[1].capture.id);
        expect((await store.getCaptures()).filter((c) => c.clientId === 'c-2')).toHaveLength(1);
      });

      it('treats the same clientId under another origin as another capture', async () => {
        const a = await store.createCaptureOnce({ text: 'same id', origin: 'shortcut', clientId: 'c-3' });
        const b = await store.createCaptureOnce({ text: 'same id', origin: 'bar', clientId: 'c-3' });

        expect(b.created).toBe(true);
        expect(b.capture.id).not.toBe(a.capture.id);
      });

      it('never merges captures without a clientId', async () => {
        const a = await store.createCaptureOnce({ text: 'no id' });
        const b = await store.createCaptureOnce({ text: 'no id' });

        expect([a.created, b.created]).toEqual([true, true]);
        expect(a.capture.id).not.toBe(b.capture.id);
        expect(a.capture.clientId).toBeUndefined();
      });

      it('finds the capture held for an (origin, clientId) pair, and null for any other', async () => {
        const first = await store.createCaptureOnce({ text: 'find me', origin: 'shortcut', clientId: 'c-5' });

        expect((await store.findCaptureByClientId('shortcut', 'c-5'))?.id).toBe(first.capture.id);
        expect(await store.findCaptureByClientId('bar', 'c-5')).toBeNull();
        expect(await store.findCaptureByClientId('shortcut', 'nope')).toBeNull();
      });

      it('createCapture returns the existing capture for a repeated pair', async () => {
        const first = await store.createCapture({ text: 'plain repeat', clientId: 'c-4' });
        const again = await store.createCapture({ text: 'plain repeat', clientId: 'c-4' });
        expect(again.id).toBe(first.id);
      });

      it('refuses a clientId that is not a short string', async () => {
        await expect(store.createCapture({ text: 'x', clientId: 5 })).rejects.toThrow(/clientId/);
        await expect(store.createCapture({ text: 'x', clientId: '' })).rejects.toThrow(/clientId/);
      });
    });

    describe('reviews', () => {
      const MONDAY = '2026-03-02';
      /** The Monday of the week containing today. */
      const thisMonday = () => weekDayKeys(today())[0];

      it('lists every review, oldest week first', async () => {
        const seeded = await store.getReviews();
        await store.saveReview({ period: 'week', from: '2026-03-09', lever: 'b' });
        const first = await store.saveReview({ period: 'week', from: MONDAY, lever: 'a' });
        const all = await store.getReviews();
        expect(all.map((r) => r.from)).toEqual([...seeded.map((r) => r.from), MONDAY, '2026-03-09'].sort());
        expect(all).toContainEqual(first);
      });

      it('reads none for a week with no review', async () => {
        expect(await store.getReview('week', MONDAY)).toBeNull();
      });

      it('creates a review on first save, with empty answers and no completion', async () => {
        const review = await store.saveReview({ period: 'week', from: MONDAY, lever: 'Walk first' });
        expect(review).toMatchObject({
          period: 'week',
          from: MONDAY,
          answers: { worked: '', heldBack: '', change: '' },
          lever: 'Walk first',
          completedAt: null,
        });
        expect(review.id).toMatch(/^review_/);
        expect(await store.getReview('week', MONDAY)).toEqual(review);
      });

      it('merges into the one review of that period and day, writing only the fields given', async () => {
        const first = await store.saveReview({ period: 'week', from: MONDAY, answers: { worked: 'Mornings' } });
        const second = await store.saveReview({ period: 'week', from: MONDAY, answers: { change: 'Earlier' } });
        const third = await store.saveReview({ period: 'week', from: MONDAY, lever: 'Plan Sunday' });
        expect(second.id).toBe(first.id);
        expect(third.id).toBe(first.id);
        expect(third.answers).toEqual({ worked: 'Mornings', heldBack: '', change: 'Earlier' });
        expect(third.lever).toBe('Plan Sunday');
        expect(third.createdAt).toBe(first.createdAt);
      });

      it('keeps both when an answer and the lever are saved at the same moment', async () => {
        await Promise.all([
          store.saveReview({ period: 'week', from: MONDAY, answers: { heldBack: 'Meetings' } }),
          store.saveReview({ period: 'week', from: MONDAY, lever: 'Block mornings' }),
        ]);
        const review = await store.getReview('week', MONDAY);
        expect(review?.answers.heldBack).toBe('Meetings');
        expect(review?.lever).toBe('Block mornings');
      });

      it('completes once: sets completedAt and writes review.completed in the same write', async () => {
        const before = (await store.getEvents()).filter((e) => e.type === 'review.completed').length;
        const done = await store.saveReview({ period: 'week', from: MONDAY, completed: true });
        expect(typeof done.completedAt).toBe('string');
        const events = (await store.getEvents()).filter((e) => e.type === 'review.completed');
        expect(events).toHaveLength(before + 1);
        expect(events.find((e) => e.subject === done.id)).toMatchObject({ source: 'user' });
      });

      it('a correction after completion keeps completedAt and writes no event', async () => {
        const done = await store.saveReview({ period: 'week', from: MONDAY, completed: true });
        const again = await store.saveReview({ period: 'week', from: MONDAY, completed: true });
        const fixed = await store.saveReview({ period: 'week', from: MONDAY, answers: { worked: 'Fixed' } });
        expect(again.completedAt).toBe(done.completedAt);
        expect(fixed.completedAt).toBe(done.completedAt);
        expect(fixed.answers.worked).toBe('Fixed');
        const events = (await store.getEvents()).filter((e) => e.subject === done.id);
        expect(events).toHaveLength(1);
      });

      it('completes exactly once under concurrent completions', async () => {
        await Promise.all([
          store.saveReview({ period: 'week', from: MONDAY, completed: true }),
          store.saveReview({ period: 'week', from: MONDAY, completed: true }),
        ]);
        const review = await store.getReview('week', MONDAY);
        const events = (await store.getEvents()).filter((e) => e.subject === review?.id);
        expect(events).toHaveLength(1);
      });

      it('deleting removes the review and leaves its event', async () => {
        const done = await store.saveReview({ period: 'week', from: MONDAY, completed: true });
        expect(await store.deleteReview('week', MONDAY)).toBe(true);
        expect(await store.getReview('week', MONDAY)).toBeNull();
        expect((await store.getEvents()).some((e) => e.subject === done.id)).toBe(true);
        expect(await store.deleteReview('week', MONDAY)).toBe(false);
      });

      it('accepts this week, refuses a later one', async () => {
        await expect(store.saveReview({ period: 'week', from: thisMonday() })).resolves.toBeTruthy();
        await expect(
          store.saveReview({ period: 'week', from: shiftDayKey(thisMonday(), 7) })
        ).rejects.toThrow(/future|after/);
      });

      it.each([
        ['a day that is not the first of its week', { period: 'week', from: '2026-03-03' }],
        ['an unknown period', { period: 'month', from: MONDAY }],
        ['a malformed day', { period: 'week', from: '5 Jan' }],
        ['an over-long answer', { period: 'week', from: MONDAY, answers: { worked: 'x'.repeat(limits.reviewAnswerMaxLength + 1) } }],
        ['an over-long lever', { period: 'week', from: MONDAY, lever: 'x'.repeat(limits.reviewLeverMaxLength + 1) }],
        ['an unknown field', { period: 'week', from: MONDAY, mood: 'good' }],
        ['an unknown answer', { period: 'week', from: MONDAY, answers: { other: 'x' } }],
        ['a non-string answer', { period: 'week', from: MONDAY, answers: { worked: 3 } }],
        ['completed: false', { period: 'week', from: MONDAY, completed: false }],
      ])('refuses %s and writes nothing', async (_label, input) => {
        await expect(store.saveReview(/** @type {any} */ (input))).rejects.toThrow();
        expect(await store.getReview('week', MONDAY)).toBeNull();
      });

      it('refuses to read or delete with an unknown period or a bad day', async () => {
        await expect(store.getReview('month', MONDAY)).rejects.toThrow();
        await expect(store.getReview('week', 'nope')).rejects.toThrow();
        await expect(store.deleteReview('month', MONDAY)).rejects.toThrow();
      });
    });

    describe('experiments (ADR 0089)', () => {
      const todayKey = () => today();
      /** A two-week experiment starting `offset` days from today. */
      const twoWeeks = (offset = 0, extra = {}) => ({
        change: 'Phone out of the bedroom',
        measure: 'Energy',
        from: shiftDayKey(todayKey(), offset),
        to: shiftDayKey(todayKey(), offset + 13),
        ...extra,
      });

      it('declares one, open, with an event, and lists them by first day', async () => {
        const later = await store.declareExperiment(twoWeeks(14));
        const first = await store.declareExperiment(twoWeeks(0, { change: '  No coffee after noon ' }));

        expect(first).toMatchObject({ change: 'No coffee after noon', measure: 'Energy', closedOn: null, verdict: null, note: '' });
        expect(first.id.startsWith('experiment_')).toBe(true);
        expect((await store.getExperiments()).map((e) => e.id)).toEqual([first.id, later.id]);
        expect(await store.getExperiment(first.id)).toEqual(first);
        expect((await store.getEvents()).some((e) => e.type === 'experiment.declared' && e.subject === first.id)).toBe(true);
      });

      it.each([
        ['a blank change', () => ({ change: '  ' })],
        ['an over-long change', () => ({ change: 'x'.repeat(limits.experimentLineMaxLength + 1) })],
        ['a first day already gone', () => ({ from: shiftDayKey(today(), -1) })],
        ['a first day too far ahead', () => ({ from: shiftDayKey(today(), limits.experimentStartWithinDays + 1), to: shiftDayKey(today(), limits.experimentStartWithinDays + 14) })],
        ['too short a stretch', () => ({ to: shiftDayKey(today(), limits.experimentMinDays - 2) })],
        ['too long a stretch', () => ({ to: shiftDayKey(today(), limits.experimentMaxDays) })],
        ['a last day before the first', () => ({ to: shiftDayKey(today(), -3) })],
        ['an unknown field', () => ({ verdict: 'keep' })],
      ])('refuses %s and writes nothing', async (_label, extra) => {
        await expect(store.declareExperiment(twoWeeks(0, extra()))).rejects.toThrow();
        expect(await store.getExperiments()).toEqual([]);
      });

      it('refuses one that shares a day with another', async () => {
        await store.declareExperiment(twoWeeks(0));
        await expect(store.declareExperiment(twoWeeks(13))).rejects.toThrow(/one at a time/);
        await expect(store.declareExperiment(twoWeeks(14))).resolves.toBeTruthy();
      });

      it('corrects an open one: the change, the measure, the last day; the first day only before it starts', async () => {
        const running = await store.declareExperiment(twoWeeks(0));
        const fixed = await store.updateExperiment(running.id, { change: 'Phone in the kitchen', measure: '', to: shiftDayKey(todayKey(), 5) });
        expect(fixed).toMatchObject({ change: 'Phone in the kitchen', measure: '', to: shiftDayKey(todayKey(), 5) });
        await expect(store.updateExperiment(running.id, { from: shiftDayKey(todayKey(), 1) })).rejects.toThrow(/keeps its first day/);
        await expect(store.updateExperiment(running.id, { to: shiftDayKey(todayKey(), -1) })).rejects.toThrow();
        await expect(store.updateExperiment(running.id, { verdict: 'keep' })).rejects.toThrow(/unknown field/);

        const planned = await store.declareExperiment(twoWeeks(0, { from: shiftDayKey(todayKey(), 8), to: shiftDayKey(todayKey(), 16) }));
        const moved = await store.updateExperiment(planned.id, { from: shiftDayKey(todayKey(), 7) });
        expect(moved.from).toBe(shiftDayKey(todayKey(), 7));
        await expect(store.updateExperiment(planned.id, { from: shiftDayKey(todayKey(), 5) })).rejects.toThrow(/one at a time/);
      });

      it('closes one that has started with a verdict, once, ending it early', async () => {
        const experiment = await store.declareExperiment(twoWeeks(0));
        const closed = await store.closeExperiment(experiment.id, { verdict: 'keep', note: 'Slept better' });

        expect(closed).toMatchObject({ closedOn: todayKey(), verdict: 'keep', note: 'Slept better', to: experiment.to });
        expect((await store.getEvents()).find((e) => e.type === 'experiment.closed' && e.subject === experiment.id)?.payload).toEqual({ verdict: 'keep' });
        await expect(store.closeExperiment(experiment.id, { verdict: 'drop' })).rejects.toThrow(/closed on/);
        // Ended early: its days are over, so the next one may start tomorrow.
        await expect(store.declareExperiment(twoWeeks(1))).resolves.toBeTruthy();
      });

      it('refuses to close one that has not started, or with an unknown verdict', async () => {
        const planned = await store.declareExperiment(twoWeeks(3));
        await expect(store.closeExperiment(planned.id, { verdict: 'keep' })).rejects.toThrow(/delete it instead/);
        const running = await store.declareExperiment(twoWeeks(0, { to: shiftDayKey(todayKey(), 2) }));
        await expect(store.closeExperiment(running.id, { verdict: 'maybe' })).rejects.toThrow(/verdict/);
        await expect(store.closeExperiment('experiment_missing', { verdict: 'keep' })).rejects.toThrow(/no experiment/);
      });

      it('keeps a closed one\'s change and days, and lets its verdict and note be corrected', async () => {
        const experiment = await store.declareExperiment(twoWeeks(0));
        await store.closeExperiment(experiment.id, { verdict: 'unclear' });
        await expect(store.updateExperiment(experiment.id, { change: 'Other' })).rejects.toThrow(/unknown field/);
        expect(await store.updateExperiment(experiment.id, { verdict: 'drop', note: 'No difference' })).toMatchObject({ verdict: 'drop', note: 'No difference' });
      });

      it('deletes one, whatever its state', async () => {
        const experiment = await store.declareExperiment(twoWeeks(0));
        expect(await store.deleteExperiment(experiment.id)).toBe(true);
        expect(await store.getExperiment(experiment.id)).toBeNull();
        expect(await store.deleteExperiment(experiment.id)).toBe(false);
      });

      it('declares a challenge: an experiment measured by habits, linked measured_by in the same write (ADR 0098)', async () => {
        const phone = await store.createHabit({ label: 'No phone in the first hour', type: 'check', target: null });
        const pages = await store.createHabit({ label: 'Pages read', type: 'counter', target: 10 });
        const challenge = await store.declareExperiment(twoWeeks(0, { habitIds: [phone.id, pages.id] }));

        const links = await store.getLinks({ from: challenge.id, rel: 'measured_by' });
        expect(links.map((link) => link.to).sort()).toEqual([phone.id, pages.id].sort());
        expect(links.every((link) => link.confidence === null && link.source === 'user')).toBe(true);

        expect(await store.deleteExperiment(challenge.id)).toBe(true);
        expect(await store.getLinks({ rel: 'measured_by' })).toEqual([]);
      });

      it('refuses a challenge on an unknown, archived or repeated habit, and a measured_by link made by hand', async () => {
        const phone = await store.createHabit({ label: 'No phone in the first hour', type: 'check', target: null });
        const old = await store.createHabit({ label: 'Old habit', type: 'check', target: null });
        await store.updateHabit(old.id, { archived: true });

        await expect(store.declareExperiment(twoWeeks(0, { habitIds: ['habit_nope'] }))).rejects.toThrow(/no habit/);
        await expect(store.declareExperiment(twoWeeks(0, { habitIds: [old.id] }))).rejects.toThrow(/archived/);
        await expect(store.declareExperiment(twoWeeks(0, { habitIds: [phone.id, phone.id] }))).rejects.toThrow(/twice/);
        await expect(store.declareExperiment(twoWeeks(0, { habitIds: ['goal_x'] }))).rejects.toThrow();
        await expect(store.declareExperiment(twoWeeks(0, { habitIds: phone.id }))).rejects.toThrow(/list/);
        expect(await store.getExperiments()).toEqual([]);
        expect(await store.getLinks({ rel: 'measured_by' })).toEqual([]);

        const plain = await store.declareExperiment(twoWeeks(0));
        await expect(store.createLink({ from: plain.id, to: phone.id, rel: 'measured_by' })).rejects.toThrow(/declared/);
      });
    });

    describe('if-then commitments (ADR 0090)', () => {
      const ifThen = (/** @type {string} */ goalId, extra = {}) => ({ when: 'I miss a session', action: 'I book Saturday', goalId, ...extra });

      it('makes one on a goal, linked protects in the same write', async () => {
        const goal = await store.createGoal({ name: 'Run 10k', horizon: 'month' });
        const commitment = await store.createCommitment(ifThen(goal.id, { when: '  I skip a run ' }));

        expect(commitment).toMatchObject({ when: 'I skip a run', action: 'I book Saturday', droppedOn: null });
        expect(commitment.id.startsWith('commitment_')).toBe(true);
        expect(await store.getLinks({ from: commitment.id, rel: 'protects' })).toMatchObject([{ to: goal.id }]);
        expect(await store.getCommitment(commitment.id)).toEqual(commitment);
        expect((await store.getCommitments()).map((c) => c.id)).toEqual([commitment.id]);
      });

      it('refuses a blank half, an unknown or done goal, an unknown field, and a protects link made by hand', async () => {
        const goal = await store.createGoal({ name: 'Run 10k', horizon: 'month' });
        await expect(store.createCommitment(ifThen(goal.id, { when: ' ' }))).rejects.toThrow(/when/);
        await expect(store.createCommitment(ifThen(goal.id, { action: 'x'.repeat(limits.commitmentLineMaxLength + 1) }))).rejects.toThrow(/action/);
        await expect(store.createCommitment(ifThen('goal_missing'))).rejects.toThrow(/no goal/);
        await expect(store.createCommitment(ifThen('task_1'))).rejects.toThrow(/goal/);
        await expect(store.createCommitment(ifThen(goal.id, { droppedOn: null }))).rejects.toThrow(/unknown field/);
        const done = await store.createGoal({ name: 'Old', horizon: 'week' });
        await store.updateGoal(done.id, { done: true });
        await expect(store.createCommitment(ifThen(done.id))).rejects.toThrow(/done goal/);
        expect(await store.getCommitments()).toEqual([]);

        const task = await store.createTask({ title: 'x' });
        await expect(store.createLink({ from: task.id, to: goal.id, rel: 'protects' })).rejects.toThrow(/createCommitment/);
      });

      it('corrects one, drops it once, then refuses corrections', async () => {
        const goal = await store.createGoal({ name: 'Run 10k', horizon: 'month' });
        const commitment = await store.createCommitment(ifThen(goal.id));
        expect(await store.updateCommitment(commitment.id, { action: 'I run Sunday' })).toMatchObject({ action: 'I run Sunday' });

        const dropped = await store.dropCommitment(commitment.id);
        expect(dropped.droppedOn).toBe(today());
        await expect(store.dropCommitment(commitment.id)).rejects.toThrow(/dropped on/);
        await expect(store.updateCommitment(commitment.id, { when: 'x' })).rejects.toThrow(/dropped on/);
      });

      it('deletes one with its link, and goes with its goal', async () => {
        const goal = await store.createGoal({ name: 'Run 10k', horizon: 'month' });
        const first = await store.createCommitment(ifThen(goal.id));
        expect(await store.deleteCommitment(first.id)).toBe(true);
        expect(await store.getLinks({ from: first.id })).toEqual([]);
        expect(await store.deleteCommitment(first.id)).toBe(false);

        const second = await store.createCommitment(ifThen(goal.id));
        await store.deleteGoal(goal.id);
        expect(await store.getCommitment(second.id)).toBeNull();
        expect(await store.getLinks({ from: second.id })).toEqual([]);
      });
    });

    describe('insights: the weekly reading kept or discarded (ADR 0091)', () => {
      const MONDAY = '2026-11-23';
      const item = (/** @type {Record<string, unknown>} */ extra = {}) => ({
        week: MONDAY,
        kind: 'observation',
        text: 'Una settimana regolare.',
        cites: ['figure:mood-avg:week', 'figure:mood-avg:week'],
        status: 'kept',
        ...extra,
      });

      it('keeps one for its week, its cites once each', async () => {
        const kept = await store.saveInsight(item());
        expect(kept).toMatchObject({ week: MONDAY, kind: 'observation', text: 'Una settimana regolare.', cites: ['figure:mood-avg:week'], status: 'kept' });
        expect(kept.id.startsWith('insight_')).toBe(true);
        expect(await store.getInsights({ week: MONDAY })).toEqual([kept]);
        expect(await store.getInsights({ week: '2026-11-30' })).toEqual([]);
      });

      it('treats the same words for the same week as one item, whose status the latest save sets', async () => {
        const first = await store.saveInsight(item({ status: 'discarded' }));
        const again = await store.saveInsight(item({ status: 'kept' }));
        expect(again.id).toBe(first.id);
        expect((await store.getInsights()).map((i) => i.status)).toEqual(['kept']);
      });

      it.each([
        ['a day that is not a Monday', { week: '2026-11-24' }],
        ['an unknown kind', { kind: 'verdict' }],
        ['a blank text', { text: ' ' }],
        ['an over-long text', { text: 'x'.repeat(limits.insightTextMaxLength + 1) }],
        ['no cites', { cites: [] }],
        ['a blank cite', { cites: [' '] }],
        ['an unknown status', { status: 'maybe' }],
        ['an unknown field', { model: 'x' }],
      ])('refuses %s and writes nothing', async (_label, extra) => {
        await expect(store.saveInsight(item(extra))).rejects.toThrow();
        expect(await store.getInsights()).toEqual([]);
      });

      it('deletes one', async () => {
        const kept = await store.saveInsight(item());
        expect(await store.deleteInsight(kept.id)).toBe(true);
        expect(await store.deleteInsight(kept.id)).toBe(false);
      });
    });

    describe('the monthly wellbeing scale (ADR 0092)', () => {
      const month = () => monthOf(today());

      it('keeps a month\'s five answers, and answering again corrects it', async () => {
        const first = await store.saveWellbeingCheck({ month: '2026-10', answers: [3, 3, 2, 4, 3] });
        expect(first).toMatchObject({ month: '2026-10', answers: [3, 3, 2, 4, 3] });
        expect(first.id.startsWith('wellbeing_')).toBe(true);
        const again = await store.saveWellbeingCheck({ month: '2026-10', answers: [5, 5, 5, 5, 5] });
        expect(again.id).toBe(first.id);
        await store.saveWellbeingCheck({ month: '2026-09', answers: [0, 0, 0, 0, 0] });
        expect((await store.getWellbeingChecks()).map((check) => check.month)).toEqual(['2026-09', '2026-10']);
      });

      it.each([
        ['four answers', { answers: [1, 2, 3, 4] }],
        ['an answer above 5', { answers: [1, 2, 3, 4, 6] }],
        ['a fractional answer', { answers: [1, 2, 3, 4, 2.5] }],
        ['a malformed month', { month: '2026-1' }],
        ['an unknown field', { score: 60 }],
      ])('refuses %s and writes nothing', async (_label, extra) => {
        await expect(store.saveWellbeingCheck({ month: '2026-10', answers: [3, 3, 3, 3, 3], ...extra })).rejects.toThrow();
        expect(await store.getWellbeingChecks()).toEqual([]);
      });

      it('accepts this month, refuses one to come, and deletes a month', async () => {
        await expect(store.saveWellbeingCheck({ month: month(), answers: [3, 3, 3, 3, 3] })).resolves.toBeTruthy();
        await expect(store.saveWellbeingCheck({ month: shiftMonth(month(), 1), answers: [3, 3, 3, 3, 3] })).rejects.toThrow(/not started/);
        expect(await store.deleteWellbeingCheck(month())).toBe(true);
        expect(await store.deleteWellbeingCheck(month())).toBe(false);
      });
    });

    describe('voice notes (ADR 0093)', () => {
      const note = (/** @type {Record<string, unknown>} */ extra = {}) => ({
        file: '2026/2026-12-06/abc-123.webm',
        mediaType: 'audio/webm',
        origin: 'bar',
        clientId: null,
        saidAt: '2026-12-06T09:30:00.000Z',
        ...extra,
      });

      it('keeps a note waiting, once per origin and clientId', async () => {
        const { note: kept, created } = await store.keepVoiceNote(note({ clientId: 'rec-1' }));
        expect(created).toBe(true);
        expect(kept).toMatchObject({ file: '2026/2026-12-06/abc-123.webm', filedAt: null, failure: null, clientId: 'rec-1' });
        expect(kept.id.startsWith('voice_')).toBe(true);
        const again = await store.keepVoiceNote(note({ clientId: 'rec-1', file: '2026/2026-12-06/other.webm' }));
        expect(again).toMatchObject({ created: false, note: { id: kept.id } });
        await store.keepVoiceNote(note({ saidAt: '2026-12-05T09:30:00.000Z' }));
        expect((await store.getVoiceNotes()).map((entry) => entry.saidAt)).toEqual(['2026-12-05T09:30:00.000Z', '2026-12-06T09:30:00.000Z']);
        expect(await store.getVoiceNote(kept.id)).toMatchObject({ id: kept.id });
        expect(await store.getVoiceNote('voice_none')).toBeNull();
      });

      it('marks a note filed, or why it was not', async () => {
        const { note: kept } = await store.keepVoiceNote(note());
        expect(await store.updateVoiceNote(kept.id, { failure: 'ffmpeg failed' })).toMatchObject({ failure: 'ffmpeg failed', filedAt: null });
        const filed = await store.updateVoiceNote(kept.id, { filedAt: '2026-12-06T09:31:00.000Z', failure: null });
        expect(filed).toMatchObject({ failure: null, filedAt: '2026-12-06T09:31:00.000Z', file: kept.file });
        await expect(store.updateVoiceNote(kept.id, /** @type {any} */ ({ file: 'x' }))).rejects.toThrow(/unknown field/);
      });

      it.each([
        ['a path that climbs out', { file: '../personalos.json' }],
        ['an absolute path', { file: '/etc/passwd' }],
        ['an unknown media type', { mediaType: 'video/mp4' }],
        ['an unknown origin', { origin: 'fax' }],
        ['no saidAt', { saidAt: null }],
        ['an unknown field', { text: 'hello' }],
      ])('refuses %s and writes nothing', async (_label, extra) => {
        await expect(store.keepVoiceNote(note(extra))).rejects.toThrow();
        expect(await store.getVoiceNotes()).toEqual([]);
      });
    });

    describe('action records (ADR 0037)', () => {
      /** A record as the registry writes it after an action ran. */
      const done = (/** @type {Record<string, unknown>} */ overrides = {}) => ({
        name: 'mood.set',
        params: { value: 4 },
        day: '2026-04-02',
        origin: { type: 'checkin', id: null },
        recordRef: null,
        before: { value: null },
        status: 'done',
        error: null,
        text: 'Mood 4',
        source: 'checkin',
        ...overrides,
      });

      it('starts empty in the seed', async () => {
        expect(await store.getActionRecords()).toEqual([]);
      });

      it('keeps a record with its envelope, and reads it back by id', async () => {
        const record = await store.createActionRecord(done());

        expect(record.id).toMatch(/^action_/);
        expect(record.createdAt).toBe(record.updatedAt);
        expect(record).toMatchObject(done());
        expect(await store.getActionRecord(record.id)).toEqual(record);
        expect(await store.getActionRecord('action_missing')).toBeNull();
      });

      it('keeps params and before as they read back from storage, JSON and nothing else', async () => {
        const record = await store.createActionRecord(
          done({ params: { habitId: 'habit_move', value: true, dropped: undefined }, before: { value: null, skip: 'forgotten' } })
        );

        expect(record.params).toEqual({ habitId: 'habit_move', value: true });
        expect('dropped' in record.params).toBe(false);
        expect((await store.getActionRecord(record.id))?.before).toEqual({ value: null, skip: 'forgotten' });
        // No `before` is null, not missing.
        expect((await store.createActionRecord(done({ before: undefined }))).before).toBeNull();
      });

      it('keeps a failed record with its error', async () => {
        const failed = await store.createActionRecord(done({ status: 'failed', error: 'no habit with id habit_x' }));
        expect(failed.status).toBe('failed');
        expect(failed.error).toBe('no habit with id habit_x');
      });

      it.each([
        ['a blank name', { name: ' ' }],
        ['params that are not an object', { params: [1] }],
        ['a day that is not a day key', { day: '2 April' }],
        ['an origin outside the vocabulary', { origin: { type: 'telegram', id: null } }],
        ['an origin id that is not a reference', { origin: { type: 'capture', id: 'nope' } }],
        ['a recordRef that is not a reference', { recordRef: 'task 1' }],
        ['a record created undone', { status: 'undone' }],
        ['a status outside the list', { status: 'maybe' }],
        ['a failed record with no error', { status: 'failed', error: null }],
        ['a done record with an error', { error: 'something' }],
        ['a blank text', { text: '' }],
        ['a source outside the vocabulary', { source: 'telegram' }],
      ])('refuses %s and writes nothing', async (_label, overrides) => {
        await expect(store.createActionRecord(done(overrides))).rejects.toThrow();
        expect(await store.getActionRecords()).toEqual([]);
      });

      it('lists newest first, by day, by origin and capped', async () => {
        const first = await store.createActionRecord(done({ origin: { type: 'capture', id: 'capture_seed_1' } }));
        const second = await store.createActionRecord(done({ day: '2026-04-03' }));
        const third = await store.createActionRecord(done({ origin: { type: 'capture', id: 'capture_seed_2' } }));

        expect((await store.getActionRecords()).map((r) => r.id)).toEqual([third.id, second.id, first.id]);
        expect((await store.getActionRecords({ day: '2026-04-02' })).map((r) => r.id)).toEqual([third.id, first.id]);
        expect((await store.getActionRecords({ origin: { type: 'capture' } })).map((r) => r.id)).toEqual([third.id, first.id]);
        expect(
          (await store.getActionRecords({ origin: { type: 'capture', id: 'capture_seed_1' } })).map((r) => r.id)
        ).toEqual([first.id]);
        expect((await store.getActionRecords({ origin: { type: 'checkin', id: null } })).map((r) => r.id)).toEqual([second.id]);
        expect((await store.getActionRecords({ limit: 1 })).map((r) => r.id)).toEqual([third.id]);
      });

      it('marks a done record undone, once', async () => {
        const record = await store.createActionRecord(done());

        const undone = await store.updateActionRecord(record.id, { status: 'undone' });
        expect(undone.status).toBe('undone');
        expect(undone.createdAt).toBe(record.createdAt);
        expect(await store.getActionRecord(record.id)).toEqual(undone);

        await expect(store.updateActionRecord(record.id, { status: 'undone' })).rejects.toThrow(/already undone/);
      });

      it('keeps a proposal that wrote nothing, then accepts it once with what it wrote (ADR 0080)', async () => {
        const proposal = await store.createActionRecord(done({ status: 'proposed' }));
        expect(proposal).toMatchObject({ status: 'proposed', recordRef: null, error: null });

        const accepted = await store.updateActionRecord(proposal.id, { status: 'done', recordRef: 'task_seed_1', before: null });
        expect(accepted).toMatchObject({ status: 'done', recordRef: 'task_seed_1' });
        await expect(store.updateActionRecord(proposal.id, { status: 'done', recordRef: 'task_seed_1', before: null })).rejects.toThrow(/already accepted/);
      });

      it('discards a proposal once, and never makes it after', async () => {
        const proposal = await store.createActionRecord(done({ status: 'proposed' }));
        expect((await store.updateActionRecord(proposal.id, { status: 'discarded' })).status).toBe('discarded');
        await expect(store.updateActionRecord(proposal.id, { status: 'done', recordRef: 'task_seed_1', before: null })).rejects.toThrow(/discarded/);
        await expect(store.updateActionRecord(proposal.id, { status: 'discarded' })).rejects.toThrow(/discarded/);
      });

      it('refuses a proposal created as if it had written something, and what it wrote set on a done record', async () => {
        await expect(store.createActionRecord(done({ status: 'proposed', recordRef: 'task_seed_1' }))).rejects.toThrow(/written nothing/);
        const record = await store.createActionRecord(done());
        await expect(store.updateActionRecord(record.id, { recordRef: 'task_seed_1' })).rejects.toThrow(/only when its proposal is accepted/);
        await expect(store.updateActionRecord(record.id, { status: 'discarded' })).rejects.toThrow();
      });

      it('refuses any other change to a record', async () => {
        const record = await store.createActionRecord(done());
        const failed = await store.createActionRecord(done({ status: 'failed', error: 'x' }));

        await expect(store.updateActionRecord(record.id, /** @type {any} */ ({ status: 'done' }))).rejects.toThrow();
        await expect(store.updateActionRecord(record.id, /** @type {any} */ ({ status: 'failed' }))).rejects.toThrow();
        await expect(store.updateActionRecord(record.id, /** @type {any} */ ({ text: 'Mood 5' }))).rejects.toThrow();
        await expect(store.updateActionRecord(failed.id, { status: 'undone' })).rejects.toThrow();
        await expect(store.updateActionRecord('action_missing', { status: 'undone' })).rejects.toThrow();
        expect(await store.getActionRecord(record.id)).toEqual(record);
      });
    });

    describe('clearHabitValue', () => {
      const DAY = '2026-04-02';

      it("removes one habit's value for a day, leaving the others and the skip reasons", async () => {
        await store.logHabitValue({ date: DAY, habitId: 'habit_move', value: true });
        await store.logHabitValue({ date: DAY, habitId: 'habit_water', value: 0 });
        await store.setHabitSkip({ date: DAY, habitId: 'habit_water', reason: 'forgotten' });

        const log = await store.clearHabitValue({ date: DAY, habitId: 'habit_water' });

        expect(log.habits).toEqual({ habit_move: true });
        expect(log.skips).toEqual({ habit_water: 'forgotten' });
        expect(await store.getDailyLog(DAY)).toEqual(log);
      });

      it('makes a day with nothing else recorded read as unrecorded again', async () => {
        await store.logHabitValue({ date: DAY, habitId: 'habit_move', value: false });
        expect((await store.clearHabitValue({ date: DAY, habitId: 'habit_move' })).habits).toEqual({});
      });

      it('writes nothing for a habit with no value that day', async () => {
        const days = await store.getLoggedDays();
        await store.clearHabitValue({ date: DAY, habitId: 'habit_move' });
        expect(await store.getLoggedDays()).toEqual(days);
      });

      it('refuses a future day and an unknown habit', async () => {
        await expect(store.clearHabitValue({ date: shiftDayKey(today(), 1), habitId: 'habit_move' })).rejects.toThrow();
        await expect(store.clearHabitValue({ date: DAY, habitId: 'habit_nope' })).rejects.toThrow();
      });
    });

    describe('reset', () => {
      it('restores the seeded state', async () => {
        // Restoring from the seed is the destructive factory reset this
        // whole design hangs on. If it stops working, nothing else warns you.
        const seededTasks = await store.getTasks();
        const seededFocus = (await store.getProfile()).focus;

        await store.createTask({ title: 'Throwaway' });
        await store.updateProfile({ focus: 'Something else entirely' });
        await store.reset();

        expect(await store.getTasks()).toHaveLength(seededTasks.length);
        expect((await store.getProfile()).focus).toBe(seededFocus);
      });

      it('reports where the discarded state was backed up', async () => {
        // Whatever "reset" is about to discard might be a real life, not a
        // demo left over from setup -- every adapter must say where it went,
        // not just the JSON one. What the identifier means is the adapter's
        // business; that it exists whenever there was something real to
        // protect is the contract.
        await store.updateProfile({ focus: 'Not the seed' });
        expect(await store.reset()).toBeTruthy();
      });
    });
  });
}
