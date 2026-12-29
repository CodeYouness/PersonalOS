/**
 * Where the document lives: a JSON file (file.js) or SQLite
 * (../sqlite/database.js), chosen by `PERSONALOS_STORAGE` (ADR 0086). The
 * adapter in index.js holds every domain rule once and reaches its document
 * only through these functions, so both storages answer the same contract
 * suite.
 */

import { unlink } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';

import { env } from '../../config/env.js';
import * as file from './file.js';
import * as sqlite from '../sqlite/database.js';

const backend = env.storage === 'sqlite' ? sqlite : file;

/** Which storage is active: `json` or `sqlite`. */
export const storageKind = env.storage;

export const readSeed = () => backend.readSeed();
export const readState = () => backend.readState();
export const workingPath = () => backend.workingPath();
export const resetState = () => backend.resetState();
export const backupState = (/** @type {string} */ label) => backend.backupState(label);
export const listBackupFolders = (/** @type {string} */ destination) => backend.listBackupFolders(destination);
export const removeBackupFolders = (/** @type {string} */ destination, /** @type {readonly string[]} */ names) =>
  backend.removeBackupFolders(destination, names);
export const backupTo = (/** @type {string} */ destination, /** @type {string} */ folderName, /** @type {{ key?: string | null }} */ options = {}) => backend.backupTo(destination, folderName, options);
/**
 * The searchable records holding every term, from the index -- or null when
 * the storage has none and the caller scans (ADR 0087).
 *
 * @param {readonly string[]} terms
 * @returns {Promise<{ kind: string, id: string }[] | null>}
 */
export const searchIds = (terms) => backend.searchIds(terms);
export const moveDataTo = (/** @type {string} */ destination, /** @type {{ write: boolean }} */ options) => backend.moveDataTo(destination, options);

/**
 * @template T
 * @param {(state: import('./file.js').PersonalOsState) => T} mutate
 * @returns {Promise<T>}
 */
export const updateState = (mutate) => backend.updateState(mutate);

/**
 * @template T
 * @param {string} label
 * @param {(state: import('./file.js').PersonalOsState) => T} mutate
 * @returns {Promise<{ backupPath: string, result: T }>}
 */
export const updateStateWithBackup = (label, mutate) => backend.updateStateWithBackup(label, mutate);

/**
 * Converts the data from one storage to the other (ADR 0086): the plan, or
 * -- with `write` -- the conversion. The source is read (and migrated) as
 * the app reads it, written whole into the target, read back and compared;
 * only when they are equal is the source put aside under a `.converted-`
 * name and a `converted.json` marker written, so a command still on the old
 * storage stops instead of starting from the seed. Refused when the source
 * has no document or the target already has one.
 *
 * @param {'json' | 'sqlite'} to
 * @param {{ write: boolean }} options
 * @returns {Promise<{ from: string, to: string, records: number, asidePath: string | null }>}
 */
export async function convertStorage(to, { write }) {
  if (to !== 'json' && to !== 'sqlite') throw new Error('convert to "json" or "sqlite", received ' + JSON.stringify(to));
  const source = to === 'sqlite' ? file : sqlite;
  const target = to === 'sqlite' ? sqlite : file;
  if (!(await source.hasDocument())) throw new Error('there is no ' + source.workingPath() + ' to convert');
  if (await target.hasDocument()) throw new Error(target.workingPath() + ' already holds data: put it aside first');

  const state = await source.readState();
  let records = Object.keys(state.dailyLogs).length;
  for (const value of Object.values(state)) if (Array.isArray(value)) records += value.length;
  const plan = { from: source.workingPath(), to: target.workingPath(), records, asidePath: /** @type {string | null} */ (null) };
  if (!write) return plan;

  await target.writeFreshState(state);
  const written = await target.readState();
  if (!isDeepStrictEqual(written, state)) {
    if (to === 'sqlite') await sqlite.removeDatabase();
    else await unlink(file.workingPath());
    throw new Error('the converted data did not read back the same; nothing was changed');
  }
  plan.asidePath = await source.putDocumentAside();
  await file.writeConvertedMarker(to);
  return plan;
}
