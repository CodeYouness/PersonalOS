/**
 * Opening a sealed backup (ADR 0109): every `*.sealed` file of a backup
 * folder, unsealed into the same place under another folder. Reads the
 * backup and writes the target; it never touches the data directory, so
 * putting the files back is a step of its own, done by hand with the server
 * stopped (docs/development.md, "Restoring by hand").
 */

import { mkdir, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

import { SEALED_SUFFIX, createUnsealer } from './seal.js';

/** What iCloud Drive names the stub of a file it removed from the disk (`.<name>.icloud`). */
const CLOUD_STUB_SUFFIX = '.icloud';

/**
 * @param {string} backupFolder a `personalos-backup-<day>` folder holding sealed files
 * @param {string} target where the files go; made if missing, and it must be empty
 * @param {string} key the key the backup was sealed with
 * @returns {Promise<{ files: string[], bytes: number }>} what was opened,
 *   as paths under the target with `/` between their parts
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
  return { files, bytes };
}
