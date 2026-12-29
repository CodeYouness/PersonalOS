/** One at a time per key (lib/domain/in-turn.js). */

import { expect, it } from 'vitest';

import { inTurn } from '@/lib/domain/in-turn.js';

const tick = () => new Promise((resolve) => setTimeout(resolve, 1));

it('runs work for one key in the order it was asked, and other keys alongside', async () => {
  /** @type {string[]} */
  const seen = [];
  const work = (/** @type {string} */ name) => async () => {
    seen.push(name + ' starts');
    await tick();
    seen.push(name + ' ends');
    return name;
  };
  const results = await Promise.all([inTurn('a', work('a1')), inTurn('a', work('a2')), inTurn('b', work('b1'))]);
  expect(results).toEqual(['a1', 'a2', 'b1']);
  expect(seen.indexOf('a1 ends')).toBeLessThan(seen.indexOf('a2 starts'));
  expect(seen.indexOf('b1 starts')).toBeLessThan(seen.indexOf('a1 ends'));
});

it('gives a failure to its own caller and still runs what waits behind it', async () => {
  const failed = inTurn('k', async () => { throw new Error('mine'); });
  const next = inTurn('k', async () => 'ran');
  await expect(failed).rejects.toThrow('mine');
  expect(await next).toBe('ran');
});
