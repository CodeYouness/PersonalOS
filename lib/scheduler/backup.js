/**
 * The nightly backup (#288): the data file and the finance folder copied to
 * a dated folder in the configured destination, then old copies pruned by the
 * retention in lib/domain/derive/backup-retention.js. Pruning runs only after
 * the new copy succeeded, and only on folders the backup made. With
 * PERSONALOS_BACKUP_KEY set the copy is sealed (ADR 0109), for a destination
 * that is somebody else's disk.
 */

import { env } from '../config/env.js';
import { toDayKey } from '../domain/dates.js';
import { errorMessage } from '../domain/error-message.js';
import { RUN_REASONS } from '../../personalos.config.js';
import { backupFolderName, selectBackups } from '../domain/derive/backup-retention.js';

/**
 * @param {() => string | null} destination read at run time, so an
 *   unconfigured value is a skipped run and never a start-up failure
 * @param {() => string | null} [key] the key to seal the copy with (ADR
 *   0109); null, and the copy is in the clear
 * @returns {import('./scheduler.js').Job}
 */
export function createBackupJob(destination, key = () => null) {
  return async ({ now, timezone, store }) => {
    const directory = destination();
    if (directory === null) return { outcome: 'skipped', reason: RUN_REASONS.backupDirNotSet };

    const day = toDayKey(now, timezone);
    const sealedWith = key();
    try {
      await store.backupTo(directory, backupFolderName(day), { key: sealedWith });
    } catch (error) {
      return { outcome: 'failed', reason: 'the copy failed: ' + (errorMessage(error)) };
    }

    // The copy is whole: from here a failure is the pruning's, not the backup's.
    const { keep, remove } = selectBackups(await store.listBackups(directory), day);
    const removed = await store.removeBackups(directory, remove);
    return { wrote: { backups: 1, backupsSealed: sealedWith === null ? 0 : 1, backupsKept: keep.length, backupsRemoved: removed } };
  };
}

export const backupJob = createBackupJob(() => env.backupDir, () => env.backupKey);
