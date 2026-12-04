/**
 * The proposals waiting on Home (ADR 0079): each line with where it was read
 * and Accept and Discard naming it; nothing at all when none waits.
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));

const { ProposalsView } = await import('@/components/Proposals.js');

/** @param {any} props */
function view(props) {
  return renderToStaticMarkup(createElement(ProposalsView, { pending: null, errors: {}, onAccept() {}, onDiscard() {}, ...props }));
}

describe('the proposals on Home', () => {
  it('is not there when none waits', () => {
    expect(view({ proposals: [] })).toBe('');
  });

  it('lists each with where it was read, Accept and Discard naming it', () => {
    const html = view({ proposals: [{ id: 'action_1', text: 'Spent 3.50 — caffè', from: 'From your note on Fri 4 December' }] });
    expect(html).toContain('To accept');
    expect(html).toContain('Spent 3.50 — caffè');
    expect(html).toContain('From your note on Fri 4 December');
    expect(html).toContain('aria-label="Accept: Spent 3.50 — caffè"');
    expect(html).toContain('aria-label="Discard: Spent 3.50 — caffè"');
  });

  it('waits while one is sent, and says why one was refused', () => {
    const html = view({ proposals: [{ id: 'action_1', text: 'Spent 3.50', from: 'x' }], pending: 'action_1', errors: { action_1: 'no account to file it on' } });
    expect(html.match(/disabled=""/g)).toHaveLength(2);
    expect(html).toContain('no account to file it on');
  });
});
