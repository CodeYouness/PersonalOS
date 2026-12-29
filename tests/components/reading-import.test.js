/** The Reading card on the Jarvis screen (ADR 0110), as static markup. */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));

const { default: ReadingImport, importSaid } = await import('@/components/ReadingImport.js');

/** @param {{ count: number, lastDay: string | null }} props */
const render = (props) => renderToStaticMarkup(createElement(ReadingImport, props));

describe('the Reading card', () => {
  it('says how far the sessions go, or that there are none', () => {
    expect(render({ count: 53, lastDay: '2026-12-28' })).toContain('53 sessions, the last on Mon 28 December');
    expect(render({ count: 0, lastDay: null })).toContain('Nothing imported yet');
  });

  it('labels its file input', () => {
    expect(render({ count: 0, lastDay: null })).toMatch(/for="reading-file".*id="reading-file" type="file"/s);
  });

  it('says what an import did', () => {
    expect(importSaid({ created: 3, updated: 0, unchanged: 50 })).toBe('Imported: 3 new, 50 already here.');
    expect(importSaid({ created: 0, updated: 0, unchanged: 53 })).toBe('Nothing new in this file.');
  });
});
