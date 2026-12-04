import { describe, expect, it } from 'vitest';

import { journalDays } from '@/lib/domain/derive/journal.js';

/** @returns {any} */
const entry = (/** @type {string} */ id, /** @type {string} */ date, /** @type {string} */ text, /** @type {string} */ time = '10:00') => ({
  id, date, text, tags: [], saidAt: date + 'T' + time + ':00.000Z', createdAt: '', updatedAt: '', source: 'user',
});

describe('journalDays (ADR 0078)', () => {
  it('lists the days with something written, newest first, with their count', () => {
    const days = journalDays([
      entry('a', '2026-11-02', 'Monday'),
      entry('b', '2026-11-04', 'Later', '18:00'),
      entry('c', '2026-11-04', 'Earlier', '08:00'),
    ]);
    expect(days).toEqual([
      { date: '2026-11-04', count: 2, opening: 'Earlier' },
      { date: '2026-11-02', count: 1, opening: 'Monday' },
    ]);
  });

  it('opens with the first words, cut at a whole word', () => {
    const [day] = journalDays([entry('a', '2026-11-04', 'One two three,\n four five')], { openingChars: 14 });
    expect(day.opening).toBe('One two three…');
    expect(journalDays([entry('a', '2026-11-04', '  short  ')])[0].opening).toBe('short');
  });

  it('is empty with nothing written', () => {
    expect(journalDays([])).toEqual([]);
  });
});
