#!/usr/bin/env node
/**
 * `npm run backup:now`: the nightly backup (#288), run by hand -- to see a
 * new destination or a new key work today instead of at 03:00. Stop
 * `npm run serve` first, as for the sync scripts: one process writes the
 * data. The run is recorded in the run log as `nightly-backup` started by
 * `user`, through the same job the scheduler runs (ADR 0063).
 */

import { env } from '../lib/config/env.js';
import { backupJob } from '../lib/scheduler/backup.js';
import { runManually } from '../lib/scheduler/run-manually.js';
import * as store from '../lib/store.js';

const run = await runManually('nightly-backup', { job: backupJob, store, timezone: env.timezone });
if (run === null) {
  console.error('the run could not be recorded in the run log');
  process.exitCode = 1;
} else if (run.outcome !== 'ok') {
  console.error('backup ' + run.outcome + ': ' + run.reason);
  process.exitCode = 1;
} else {
  const wrote = run.wrote ?? {};
  console.log(
    'backup made in ' + env.backupDir + (wrote.backupsSealed === 1 ? ', sealed' : ', NOT sealed (PERSONALOS_BACKUP_KEY is not set)') +
      '; ' + wrote.backupsKept + ' kept, ' + wrote.backupsRemoved + ' removed'
  );
}
