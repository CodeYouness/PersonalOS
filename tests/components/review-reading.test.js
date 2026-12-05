/**
 * What the coach's card decides to draw (ADR 0091): the kept items with
 * Forget, a new reading's items with what they rest on and Keep / Discard,
 * and each other outcome in its own words. Static markup; the reading is the
 * route's.
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));

const { default: ReviewReading } = await import('@/components/ReviewReading.js');

/** @param {any} props */
const render = (props) => renderToStaticMarkup(createElement(ReviewReading, { week: '2026-11-23', kept: [], ...props }));

const kept = { id: 'insight_a', week: '2026-11-23', kind: 'observation', text: 'Una settimana regolare.', cites: ['figure:mood-avg:week'], status: 'kept' };

describe('the coach\'s card', () => {
  it('offers to read the week, and says nothing is kept unless you keep it', () => {
    const html = render({});
    expect(html).toContain('Read the week');
    expect(html).toContain('nothing is kept unless you keep it');
    expect(html).not.toContain('Keep<');
  });

  it('lists what was kept, each with Forget, and offers to read again', () => {
    const html = render({ kept: [kept] });
    expect(html).toContain('Una settimana regolare.');
    expect(html).toContain('Forget');
    expect(html).toContain('Read again');
  });

  it('shows a new reading with what each item rests on, to keep or discard, and what was left out', () => {
    const view = {
      state: 'done',
      items: [{ kind: 'push', text: 'Prenota sabato?', cites: [{ ref: 'commitment_x', label: 'If I miss a session, then I book Saturday' }] }],
      dropped: 2,
    };
    const html = render({ view });
    expect(html).toContain('Commitment due');
    expect(html).toContain('If I miss a session, then I book Saturday');
    expect(html).toContain('>Keep<');
    expect(html).toContain('>Discard<');
    expect(html).toContain('2 items were left out');
  });

  it('says a quiet week, no model and a failure each in its own words', () => {
    expect(render({ view: { state: 'done', items: [], dropped: 0 } })).toContain('Nothing new worth a sentence');
    expect(render({ view: { state: 'no-model' } })).toContain('No model configured');
    expect(render({ view: { state: 'failed', message: 'The coach did not answer' } })).toContain('Try again');
  });
});
