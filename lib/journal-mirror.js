/**
 * The journal mirrored to Markdown (ADR 0088): one file per day with an
 * entry, under `<DATA_DIR>/journal/YYYY/YYYY-MM-DD.md`. The store stays the
 * truth; this folder is rebuilt from it, so it can be deleted at any time.
 *
 * `mirrorJournal` writes only the files whose text changed and removes the
 * files of days that no longer have an entry -- only files it would have
 * written, named by a day, nothing else in the folder. `startJournalMirror`
 * runs it in the `npm run serve` process once at start and then a moment
 * after each change to the store; `npm run journal:mirror` runs it by hand.
 *
 * Plain Node, relative imports only.
 */

import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { env } from './config/env.js';
import { today } from './domain/dates.js';
import { errorMessage } from './domain/error-message.js';
import { journalDayFile, journalDayMarkdown } from './domain/journal-markdown.js';
import { getJournalEntries, onStoreChange } from './store.js';

/** The earliest day the mirror reads from: every entry the store holds. */
const FIRST_DAY = '1900-01-01';

/** A year folder and a day file the mirror owns. */
const YEAR_SHAPE = /^\d{4}$/;
const DAY_FILE_SHAPE = /^\d{4}-\d{2}-\d{2}\.md$/;

/** @returns {string} */
export function mirrorDirectory() {
  return path.join(path.resolve(env.dataDir), 'journal');
}

/**
 * @param {string} file
 * @returns {Promise<string | null>}
 */
async function readIfThere(file) {
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return null;
    throw error;
  }
}

/**
 * Brings the mirror up to date with the store.
 *
 * @param {{ directory?: string }} [options] `directory` for tests
 * @returns {Promise<{ written: number, removed: number, days: number }>}
 */
export async function mirrorJournal({ directory = mirrorDirectory() } = {}) {
  const entries = await getJournalEntries(FIRST_DAY, today());
  /** @type {Map<string, import('./domain/types.js').JournalEntry[]>} */
  const byDay = new Map();
  for (const entry of entries) byDay.set(entry.date, [...(byDay.get(entry.date) ?? []), entry]);

  let written = 0;
  /** @type {Set<string>} */
  const wanted = new Set();
  for (const [dayKey, dayEntries] of byDay) {
    const relative = journalDayFile(dayKey);
    wanted.add(relative);
    const file = path.join(directory, relative);
    const text = journalDayMarkdown(dayKey, dayEntries, env.timezone);
    if ((await readIfThere(file)) === text) continue;
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, text, 'utf8');
    written += 1;
  }

  let removed = 0;
  const years = await readdir(/* turbopackIgnore: true */ directory, { withFileTypes: true }).catch(() => []);
  for (const year of years) {
    if (!year.isDirectory() || !YEAR_SHAPE.test(year.name)) continue;
    for (const name of await readdir(path.join(directory, year.name))) {
      if (!DAY_FILE_SHAPE.test(name) || wanted.has(year.name + '/' + name)) continue;
      await rm(path.join(directory, year.name, name), { force: true });
      removed += 1;
    }
  }
  return { written, removed, days: byDay.size };
}

const STARTED = Symbol.for('personalos.journalMirror.started');

/** @type {{ [STARTED]?: () => void }} */
const shared = /** @type {any} */ (globalThis);

/** How long after a change the mirror waits, so a burst of writes is one pass. */
const SETTLE_MS = 2000;

/**
 * Keeps the mirror current in the `npm run serve` process (the same test as
 * the scheduler, ADR 0062): a pass at start, then one a moment after each
 * change. A failed pass is logged and never reaches the write that caused
 * it -- the store is the truth, the mirror catches up on the next change.
 *
 * @returns {boolean} whether this call started it
 */
export function startJournalMirror() {
  if (!env.schedulerEnabled || shared[STARTED] !== undefined) return false;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let pending = null;
  let running = Promise.resolve();
  const pass = () => {
    running = running
      .then(() => mirrorJournal())
      .then(
        () => undefined,
        (error) => console.error('[journal-mirror] ' + errorMessage(error))
      );
  };
  shared[STARTED] = onStoreChange(() => {
    if (pending !== null) clearTimeout(pending);
    pending = setTimeout(() => {
      pending = null;
      pass();
    }, SETTLE_MS);
    pending.unref?.();
  });
  pass();
  return true;
}
