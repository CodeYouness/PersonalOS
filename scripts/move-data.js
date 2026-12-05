#!/usr/bin/env node
/**
 * `npm run data:move -- <directory> [--write]`: moves your data out of the
 * repository into a directory of its own (ADR 0085) -- the working document,
 * its backups and the finance folder. A dry run by default: it prints what
 * would move. With --write it takes the writer lock, so it refuses while
 * `npm run serve` runs, copies every file, compares each copy with its
 * original, and only then removes the originals and leaves `moved.json`
 * behind, which refuses a fresh start from the seed in the old directory.
 *
 * Then set `DATA_DIR=<directory>` in .env.local: every command reads it, the
 * server and the scripts alike. This script does not edit .env.local.
 */

import { homedir } from 'node:os';
import path from 'node:path';

import { env } from '../lib/config/env.js';
import { moveData } from '../lib/store.js';
import { acquireLock, lockPathFor } from '../lib/writer-lock.js';

const args = process.argv.slice(2);
const write = args.includes('--write');
const targets = args.filter((arg) => arg !== '--write');
if (targets.length !== 1 || targets[0].startsWith('--')) {
  console.error('usage: npm run data:move -- <directory> [--write]');
  process.exit(2);
}
const raw = targets[0];
const destination = path.resolve(raw === '~' || raw.startsWith('~/') ? path.join(homedir(), raw.slice(1)) : raw);

const lock = write ? await acquireLock(lockPathFor(path.resolve(env.dataDir))) : null;
if (lock !== null && !lock.acquired) {
  console.error(
    'npm run serve is running (process ' + lock.holder.pid + '): stop it first, then move the data.\n' +
      'Moving while it writes could leave a write behind in the old directory.'
  );
  process.exit(1);
}

try {
  const plan = await moveData(destination, { write });
  console.log((write ? 'moved' : 'would move') + ' from ' + plan.from + ' to ' + plan.to + ':');
  for (const entry of plan.entries) console.log('  ' + entry);
  if (write) {
    console.log('\nNow add this line to .env.local (and remove any other DATA_DIR there):\n\n  DATA_DIR=' + plan.to + '\n');
    console.log('Until you do, every command stops with a message that names the new directory.');
  } else {
    console.log('\nNothing was moved. Run again with --write to move it.');
  }
} catch (error) {
  console.error('data:move: ' + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
} finally {
  if (lock !== null && lock.acquired) await lock.release();
}
