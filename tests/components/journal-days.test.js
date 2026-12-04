/**
 * The Journal's "Written lately" card (ADR 0078): a link per day with
 * something written, the day open marked, a quiet line with nothing.
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import JournalDays from '@/components/JournalDays.js';

/** @param {any[]} days @param {string} dayKey */
const render = (days, dayKey) => renderToStaticMarkup(createElement(JournalDays, { days, dayKey, windowDays: 60 }));

describe('Written lately', () => {
  it('links each day, says how many entries when more than one, and marks the day open', () => {
    const html = render(
      [
        { date: '2026-11-04', count: 2, opening: 'Earlier' },
        { date: '2026-11-02', count: 1, opening: 'Monday' },
      ],
      '2026-11-02'
    );
    expect(html).toContain('href="/journal?date=2026-11-04"');
    expect(html).toContain('2 entries');
    expect(html).not.toContain('1 entries');
    expect(html).toMatch(/class="journal-days-row is-selected" aria-current="date" href="\/journal\?date=2026-11-02"/);
    expect(html).toContain('Wed 4 Nov');
  });

  it('says one quiet line with nothing written', () => {
    expect(render([], '2026-11-04')).toContain('Nothing written in the last 60 days');
  });
});
