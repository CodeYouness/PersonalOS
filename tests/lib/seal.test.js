/** Sealing a backup's files (ADR 0109), on real files in a temporary directory. */

import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createSealer, createUnsealer, keyProblem } from '@/lib/seal.js';

const KEY = 'correct horse battery staple 42';
/** @type {string} */
let dir;
const at = (/** @type {string} */ name) => path.join(dir, name);

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'personalos-seal-'));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('a sealed file', () => {
  it('opens to the same bytes with the same key, large or empty', async () => {
    const seal = await createSealer(KEY);
    const unseal = createUnsealer(KEY);
    const large = Buffer.alloc(3 * 1024 * 1024 + 7, 'net worth ');
    for (const [name, content] of /** @type {[string, Buffer][]} */ ([['large', large], ['empty', Buffer.alloc(0)]])) {
      await writeFile(at(name), content);
      await seal(at(name), at(name + '.sealed'));
      await unseal(at(name + '.sealed'), at(name + '.back'));
      expect((await readFile(at(name + '.back'))).equals(content)).toBe(true);
    }
  });

  it('shows nothing of what it holds', async () => {
    await writeFile(at('plain'), 'IBAN IT60 X054 2811 1010 0000 0123 456');
    await (await createSealer(KEY))(at('plain'), at('plain.sealed'));
    expect((await readFile(at('plain.sealed'))).includes('IBAN')).toBe(false);
  });

  it('does not open with another key, and leaves nothing behind', async () => {
    await writeFile(at('secret'), 'x'.repeat(100));
    await (await createSealer(KEY))(at('secret'), at('secret.sealed'));
    await expect(createUnsealer('another key that is long enough')(at('secret.sealed'), at('secret.back'))).rejects.toThrow(/does not open with this key/);
    expect(await readdir(dir)).not.toContain('secret.back');
  });

  it('does not open once a byte of it changed', async () => {
    await writeFile(at('whole'), 'y'.repeat(100));
    await (await createSealer(KEY))(at('whole'), at('whole.sealed'));
    const bytes = await readFile(at('whole.sealed'));
    bytes[60] ^= 1;
    await writeFile(at('bent.sealed'), bytes);
    await expect(createUnsealer(KEY)(at('bent.sealed'), at('bent.back'))).rejects.toThrow(/changed since it was sealed/);
  });

  it('is refused when it is not one', async () => {
    await writeFile(at('other.sealed'), 'just a text file that is longer than a header and a tag');
    await expect(createUnsealer(KEY)(at('other.sealed'), at('other.back'))).rejects.toThrow(/not a sealed file/);
  });
});

describe('a key', () => {
  it('is refused when short, without being repeated', async () => {
    expect(keyProblem('short')).toMatch(/shorter than/);
    expect(keyProblem('short')).not.toContain('short ');
    await expect(createSealer('short')).rejects.toThrow(/shorter than/);
    expect(keyProblem(KEY)).toBeNull();
  });
});
