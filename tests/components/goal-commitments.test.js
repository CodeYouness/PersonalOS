/**
 * What a goal's if-then list decides to draw (ADR 0090): each one as a
 * sentence, "Due now" only while the goal slips, Drop only on one not
 * dropped, and the form only on an open goal. Static markup; the writes are
 * the routes'.
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));

const { default: GoalCommitments } = await import('@/components/GoalCommitments.js');

/** @returns {any} */
function commitment(/** @type {any} */ over = {}) {
  return { id: 'commitment_a', when: 'I miss a session', action: 'I book Saturday', droppedOn: null, ...over };
}

const steady = { slipped: null, targetPassed: false };

/** @param {any} props */
const render = (props) =>
  renderToStaticMarkup(createElement(GoalCommitments, { goalId: 'goal_a', goalDone: false, slipped: steady, commitments: [], ...props }));

describe('a goal\'s if-then commitments', () => {
  it('says how they work when there is none, and offers the form', () => {
    const html = render({});
    expect(html).toContain('No if–then yet');
    expect(html).toContain('Add if–then');
  });

  it('reads each one as a sentence, due only while the goal slips', () => {
    expect(render({ commitments: [commitment()] })).toContain('If I miss a session, then I book Saturday.');
    expect(render({ commitments: [commitment()] })).not.toContain('Due now');
    expect(render({ commitments: [commitment()], slipped: { slipped: 2, targetPassed: false } })).toContain('Due now');
  });

  it('marks a dropped one and offers no Drop on it', () => {
    const html = render({ commitments: [commitment({ droppedOn: '2026-11-10' })], slipped: { slipped: 2, targetPassed: false } });
    expect(html).toContain('Dropped');
    expect(html).not.toContain('>Drop<');
    expect(html).not.toContain('Due now');
  });

  it('offers no form on a done goal', () => {
    expect(render({ goalDone: true })).not.toContain('Add if–then');
  });
});
