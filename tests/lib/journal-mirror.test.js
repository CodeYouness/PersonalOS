/**
 * The journal's Markdown mirror (ADR 0088): one file per day, rewritten
 * from the store, and only its own files removed.
 */

import { cp, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { MIRROR_NOTICE, journalDayMarkdown } from '@/lib/domain/journal-markdown.js';

/** @type {string} */
let dataDir;
/** @type {string} */
let mirror;

beforeAll(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), 'personalos-mirror-'));
  await cp('data/seed.json', path.join(dataDir, 'seed.json'));
  process.env.DATA_DIR = dataDir;
  mirror = path.join(dataDir, 'journal');
});

afterAll(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

describe('journalDayMarkdown', () => {
  it('names the day and lists each entry under its time, oldest first, with its tags', () => {
    const entry = (/** @type {string} */ id, /** @type {string} */ saidAt, /** @type {string} */ text, /** @type {string[]} */ tags = []) =>
      /** @type {any} */ ({ id, date: '2026-04-02', text, tags, saidAt });
    const text = journalDayMarkdown(
      '2026-04-02',
      [entry('b', '2026-04-02T18:30:00Z', 'Better after lunch.', ['work']), entry('a', '2026-04-02T07:05:00Z', '  Slow start.  ')],
      'Europe/Rome'
    );
    expect(text).toBe(
      MIRROR_NOTICE + '\n\n# Thursday 2 April 2026\n\n## 09:05\n\nSlow start.\n\n## 20:30\n\nBetter after lunch.\n\nTags: work\n'
    );
  });
});

describe('mirrorJournal', () => {
  it('writes a file per day, rewrites only what changed, and removes a day left empty', async () => {
    const store = await import('@/lib/store.js');
    const { mirrorJournal } = await import('@/lib/journal-mirror.js');
    await store.resetToSeed();
    const seeded = (await store.getJournalEntries('1900-01-01', '2999-12-31')).length > 0;

    const entry = await store.createJournalEntry({ date: '2026-04-02', text: 'Caffè con Marta.' });
    await mkdir(path.join(mirror, '2026'), { recursive: true });
    await writeFile(path.join(mirror, '2026', 'notes.txt'), 'mine');

    const first = await mirrorJournal();
    const file = path.join(mirror, '2026', '2026-04-02.md');
    expect(await readFile(file, 'utf8')).toContain('Caffè con Marta.');
    expect(first.written).toBe(first.days);
    expect(seeded ? first.days : 1).toBeGreaterThanOrEqual(1);

    const before = (await stat(file)).mtimeMs;
    const again = await mirrorJournal();
    expect(again.written).toBe(0);
    expect((await stat(file)).mtimeMs).toBe(before);

    await store.deleteJournalEntry(entry.id);
    const after = await mirrorJournal();
    expect(after.removed).toBe(1);
    expect(await readdir(path.join(mirror, '2026'))).toContain('notes.txt');
    expect(await readdir(path.join(mirror, '2026'))).not.toContain('2026-04-02.md');
  });
});
