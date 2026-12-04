/** The run log moved to the Jarvis place (ADR 0079): `/manage/runs` redirects. */

import { describe, expect, it } from 'vitest';

import RunLogRedirect from '@/app/manage/runs/page.js';

describe('/manage/runs', () => {
  it('lands on Jarvis', () => {
    let digest = '';
    try {
      RunLogRedirect();
    } catch (error) {
      digest = String(/** @type {any} */ (error).digest ?? '');
    }
    expect(digest.split(';')[2]).toBe('/jarvis');
  });
});
