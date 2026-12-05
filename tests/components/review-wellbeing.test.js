/**
 * What the wellbeing card decides to draw (ADR 0092): the five WHO-5
 * statements with their six answers while the month has none, and the score
 * out of 100 with last answered month's once it has. Static markup.
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { WELLBEING_SCALE } from '@/personalos.config.js';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));

const { default: ReviewWellbeing } = await import('@/components/ReviewWellbeing.js');

/** @param {any} props */
const render = (props) => renderToStaticMarkup(createElement(ReviewWellbeing, { month: '2026-12', current: null, previous: null, ...props }));

describe('the wellbeing card', () => {
  it('asks the five statements as written, each with its six answers, while the month has none', () => {
    const html = render({});
    for (const item of WELLBEING_SCALE.items) expect(html).toContain(item);
    expect(html.match(/At no time/g)).toHaveLength(5);
    expect(html).toContain('December 2026');
    expect(html).not.toContain('out of 100');
  });

  it('shows the score out of 100 and the month answered before, with Change', () => {
    const html = render({
      current: { id: 'w1', month: '2026-12', answers: [3, 4, 2, 3, 4] },
      previous: { id: 'w0', month: '2026-11', answers: [2, 2, 2, 2, 2] },
    });
    expect(html).toContain('>64<');
    expect(html).toContain('November 2026');
    expect(html).toContain('>40<');
    expect(html).toContain('Change');
    expect(html).not.toContain('At no time');
  });
});
