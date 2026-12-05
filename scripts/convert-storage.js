#!/usr/bin/env node
/**
 * `npm run data:convert-storage -- --to sqlite|json [--write]` (ADR 0086):
 * moves the data between `personalos.json` and `personalos.sqlite` in the
 * data directory. A dry run by default: it reads the source and says how
 * many records would move. With --write it takes the writer lock, so it
 * refuses while `npm run serve` runs, writes the target, reads it back and
 * compares, then renames the source to `<file>.converted-<id>.backup` and
 * leaves `converted.json` behind.
 *
 * Then set `PERSONALOS_STORAGE=<to>` in .env.local; until then every
 * command stops with a message that says so. This script does not edit
 * .env.local.
 */

import path from 'node:path';

import { env } from '../lib/config/env.js';
import { convertStorage } from '../lib/store.js';
import { acquireLock, lockPathFor } from '../lib/writer-lock.js';

const args = process.argv.slice(2);
const write = args.includes('--write');
const at = args.indexOf('--to');
const to = at === -1 ? undefined : args[at + 1];
if (to !== 'sqlite' && to !== 'json') {
  console.error('usage: npm run data:convert-storage -- --to sqlite|json [--write]');
  process.exit(2);
}

const lock = write ? await acquireLock(lockPathFor(path.resolve(env.dataDir))) : null;
if (lock !== null && !lock.acquired) {
  console.error('npm run serve is running (process ' + lock.holder.pid + '): stop it first, then convert the data.');
  process.exit(1);
}

try {
  const plan = await convertStorage(to, { write });
  console.log((write ? 'converted ' : 'would convert ') + plan.records + ' records from ' + plan.from + ' to ' + plan.to);
  if (write) {
    console.log('the previous file is kept at ' + plan.asidePath);
    console.log('\nNow add this line to .env.local (and remove any other PERSONALOS_STORAGE there):\n\n  PERSONALOS_STORAGE=' + to + '\n');
  } else {
    console.log('\nNothing was converted. Run again with --write to convert it.');
  }
} catch (error) {
  console.error('data:convert-storage: ' + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
} finally {
  if (lock !== null && lock.acquired) await lock.release();
}
