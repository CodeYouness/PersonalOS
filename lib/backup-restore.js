/**
 * Opening a sealed backup (ADR 0109): every `*.sealed` file of a backup
 * folder, unsealed into the same place under another folder. Reads the
 * backup and writes the target; it never touches the data directory, so
 * putting the files back is a step of its own, done by hand with the server
 * stopped (docs/development.md, "Restoring by hand").
 */

import { mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';

import { MANIFEST_FILE, SEALED_SUFFIX, createUnsealer, fileDigest } from './seal.js';

/** What iCloud Drive names the stub of a file it removed from the disk (`.<name>.icloud`). */
const CLOUD_STUB_SUFFIX = '.icloud';

/**
 * @param {string} backupFolder a `personalos-backup-<day>` folder holding sealed files
 * @param {string} target where the files go; made if missing, and it must be empty
 * @param {string} key the key the backup was sealed with
 * @returns {Promise<{ files: string[], bytes: number, warnings: string[] }>}
 *   what was opened, as paths under the target with `/` between their
 *   parts, and what could not be checked. Rejects when the backup's own list
 *   says a file is missing, is not the one backed up, or was added
 */
export async function restoreBackup(backupFolder, target, key) {
  await mkdir(target, { recursive: true });
  if ((await readdir(target)).length > 0) throw new Error(target + ' is not empty: a restore never writes over anything');
  const unseal = createUnsealer(key);
  /** @type {string[]} */
  const files = [];
  let bytes = 0;
  /** @param {string} relative */
  const walk = async (relative) => {
    for (const entry of await readdir(path.join(backupFolder, relative), { withFileTypes: true })) {
      const inner = path.join(relative, entry.name);
      if (entry.isDirectory()) {
        await mkdir(path.join(target, inner));
        await walk(inner);
      } else if (entry.isFile() && entry.name.endsWith(CLOUD_STUB_SUFFIX)) {
        // A cloud client took the file off this disk and left its stub.
        // Opening the rest would be a restore with a hole in it.
        throw new Error(path.join(backupFolder, inner) + ' is not on this disk, only in the cloud: download the backup folder first (in Finder, right-click it and choose "Download Now"), then run this again');
      } else if (entry.isFile() && entry.name.endsWith(SEALED_SUFFIX)) {
        const opened = path.join(target, inner.slice(0, -SEALED_SUFFIX.length));
        await unseal(path.join(backupFolder, inner), opened);
        files.push(path.relative(target, opened).split(path.sep).join('/'));
        bytes += (await stat(opened)).size;
      }
    }
  };
  await walk('');
  if (files.length === 0) throw new Error(backupFolder + ' holds no sealed file: a backup made without a key is copied back as it is');

  // The backup's own list of its files says whether this is all of it. The
  // list is not part of the data: it is read and removed.
  if (!files.includes(MANIFEST_FILE)) {
    return { files, bytes, warnings: ['this backup carries no list of its files (an earlier version made it), so a file missing from it would not be noticed'] };
  }
  const listPath = path.join(target, MANIFEST_FILE);
  bytes -= (await stat(listPath)).size;
  const listed = readList(await readFile(listPath, 'utf8'));
  await rm(listPath);
  files.splice(files.indexOf(MANIFEST_FILE), 1);
  for (const entry of listed) {
    if (!files.includes(entry.path)) throw new Error(entry.path + ' is missing from ' + backupFolder + ': the backup is not whole');
    const opened = path.join(target, ...entry.path.split('/'));
    if ((await stat(opened)).size !== entry.bytes || (await fileDigest(opened)) !== entry.sha256) {
      throw new Error(entry.path + ' is not the file that was backed up: the backup is not whole');
    }
  }
  const known = new Set(listed.map((entry) => entry.path));
  const extra = files.find((file) => !known.has(file));
  if (extra !== undefined) throw new Error(extra + " is not in the backup's list of its files: something was added to " + backupFolder);
  return { files, bytes, warnings: [] };
}

/**
 * @param {string} text the list as written by the backup
 * @returns {{ path: string, bytes: number, sha256: string }[]}
 */
function readList(text) {
  /** @type {any} */
  let list;
  try {
    list = JSON.parse(text);
  } catch {
    list = null;
  }
  const entries = list?.version === 1 && Array.isArray(list.files) ? list.files : null;
  if (entries === null || entries.some((/** @type {any} */ entry) => typeof entry?.path !== 'string' || !Number.isSafeInteger(entry.bytes) || typeof entry.sha256 !== 'string')) {
    throw new Error("the backup's list of its files cannot be read");
  }
  return entries;
}

/**
 * What `npm run backup:restore` was asked: a folder or none, and one of
 * `--check` and `--to <folder>`.
 *
 * @param {readonly string[]} args
 * @returns {{ folder: string | null, check: boolean, to: string | null } | null} null when they make no sense
 */
export function parseRestoreArgs(args) {
  const toAt = args.indexOf('--to');
  const to = toAt === -1 ? null : (args[toAt + 1] ?? '--');
  if (to !== null && to.startsWith('--')) return null;
  // The two places `--to <folder>` takes, when it is there at all.
  const taken = toAt === -1 ? [] : [toAt, toAt + 1];
  const rest = args.filter((arg, index) => arg !== '--check' && !taken.includes(index));
  const check = args.includes('--check');
  if (check === (to !== null) || rest.length > 1 || rest.some((arg) => arg.startsWith('--'))) return null;
  return { folder: rest[0] ?? null, check, to };
}
