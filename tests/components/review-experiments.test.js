/**
 * What the Review screen's experiments decide to draw (ADR 0089): each one's
 * line from its days and today, Close only while it runs or waits for a
 * review, the verdict once closed, and the declare form only while none is
 * open. Static markup; the writes are the routes', tested with them.
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));

const { default: ReviewExperiments, experimentLine } = await import('@/components/ReviewExperiments.js');

/** @returns {any} */
function experiment(/** @type {any} */ over = {}) {
  return {
    id: 'experiment_a',
    change: 'Phone out of the bedroom',
    measure: 'Energy',
    from: '2026-11-16',
    to: '2026-11-29',
    closedOn: null,
    verdict: null,
    note: '',
    createdAt: '2026-11-15T20:00:00.000Z',
    updatedAt: '2026-11-15T20:00:00.000Z',
    source: 'user',
    ...over,
  };
}

/** @param {any[]} experiments @param {string} todayKey */
const render = (experiments, todayKey) => renderToStaticMarkup(createElement(ReviewExperiments, { experiments, todayKey }));

describe('experimentLine', () => {
  it('says where it stands from its days and today', () => {
    expect(experimentLine(experiment(), '2026-11-14')).toBe('Starts Mon 16 Nov · 14 days');
    expect(experimentLine(experiment(), '2026-11-20')).toBe('Day 5 of 14 · until Sun 29 Nov');
    expect(experimentLine(experiment(), '2026-12-01')).toBe('Ended Sun 29 Nov · 14 days · a review closes it');
    expect(experimentLine(experiment({ closedOn: '2026-11-22', verdict: 'drop' }), '2026-12-01')).toBe(
      'Mon 16 Nov to Sun 22 Nov · 7 days, ended early'
    );
  });
});

describe('the experiments card', () => {
  it('offers the declare form, and nothing to close, when there is none', () => {
    const html = render([], '2026-11-20');
    expect(html).toContain('No experiment this week.');
    expect(html).toContain('Declare');
    expect(html).not.toContain('>Close<');
  });

  it('offers Close on a running one, and no declare form while it is open', () => {
    const html = render([experiment()], '2026-11-20');
    expect(html).toContain('Phone out of the bedroom');
    expect(html).toContain('Watching: Energy');
    expect(html).toContain('>Close<');
    expect(html).not.toContain('Declare');
  });

  it('marks one whose days are over as waiting for a review', () => {
    expect(render([experiment()], '2026-12-01')).toContain('To close');
  });

  it('shows a closed one\'s verdict and note, with nothing to close, and offers the next', () => {
    const html = render([experiment({ closedOn: '2026-11-30', verdict: 'keep', note: 'Slept better' })], '2026-12-01');
    expect(html).toContain('Keep it');
    expect(html).toContain('Slept better');
    expect(html).not.toContain('>Close<');
    expect(html).toContain('Declare');
  });
});
