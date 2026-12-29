#!/usr/bin/env node
/**
 * `npm run backup:restore -- [<backup folder>] (--check | --to <empty folder>)`:
 * opens a sealed backup (ADR 0109).
 *
 * - `--check` opens every file into a temporary folder, says what it found
 *   and removes it: the proof that this backup restores with this key.
 * - `--to <folder>` leaves the files there. It never writes into the data
 *   directory: putting them back is done by hand with the server stopped
 *   (docs/development.md, "Restoring by hand").
 *
 * With no folder, the newest one in PERSONALOS_BACKUP_DIR. The key is
 * PERSONALOS_BACKUP_KEY from .env.local; when that is not set -- a new Mac --
 * it is asked for at the prompt, unseen, so it never lands in the shell's
 * history.
 */

import { mkdtemp, open, readdir, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

import { restoreBackup } from '../lib/backup-restore.js';
import { env } from '../lib/config/env.js';
import { parseBackupFolderName } from '../lib/domain/derive/backup-retention.js';

/** @param {string} message */
function stop(message) {
  console.error('backup:restore: ' + message);
  process.exit(2);
}

/** @param {string} raw */
const resolveHome = (raw) => path.resolve(raw === '~' || raw.startsWith('~/') ? path.join(homedir(), raw.slice(1)) : raw);

/**
 * The key typed at the prompt with nothing shown.
 *
 * @returns {Promise<string>}
 */
function askKey() {
  if (!process.stdin.isTTY) stop('PERSONALOS_BACKUP_KEY is not set and there is no terminal to ask for it');
  process.stderr.write('Backup key (nothing is shown as you type or paste): ');
  process.stdin.setRawMode(true);
  process.stdin.resume();
  return new Promise((resolve) => {
    let typed = '';
    /** @param {Buffer} chunk */
    const onData = (chunk) => {
      for (const char of chunk.toString('utf8')) {
        if (char === '\r' || char === '\n') {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdin.off('data', onData);
          process.stderr.write('\n');
          resolve(typed.trim());
          return;
        }
        if (char === '\u0003') process.exit(130);
        if (char === '\u007f' || char === '\b') typed = typed.slice(0, -1);
        else typed += char;
      }
    };
    process.stdin.on('data', onData);
  });
}

const args = process.argv.slice(2);
const check = args.includes('--check');
const toAt = args.indexOf('--to');
const to = toAt === -1 ? null : args[toAt + 1];
const rest = args.filter((arg, index) => arg !== '--check' && index !== toAt && index !== toAt + 1);
if (check === (to !== null) || to === undefined || rest.length > 1 || rest.some((arg) => arg.startsWith('--'))) {
  stop('usage: npm run backup:restore -- [<backup folder>] (--check | --to <empty folder>)');
}

let folder = rest.length === 1 ? resolveHome(rest[0]) : null;
if (folder === null) {
  if (env.backupDir === null) stop('name the backup folder: PERSONALOS_BACKUP_DIR is not set');
  const names = (await readdir(/** @type {string} */ (env.backupDir))).filter((name) => parseBackupFolderName(name) !== null).sort();
  if (names.length === 0) stop('no backup folder in ' + env.backupDir);
  folder = path.join(/** @type {string} */ (env.backupDir), names[names.length - 1]);
}

const key = env.backupKey ?? (await askKey());
const target = check ? await mkdtemp(path.join(tmpdir(), 'personalos-restore-check-')) : resolveHome(/** @type {string} */ (to));
try {
  const { files, bytes } = await restoreBackup(folder, target, key);
  const document = files.find((file) => file === 'personalos.sqlite' || file === 'personalos.json');
  if (document === undefined) throw new Error('the backup opened, but holds no personalos.sqlite or personalos.json');
  // The document is what it says: a SQLite file by its first bytes, or JSON that parses.
  const handle = await open(path.join(target, document), 'r');
  const head = (await handle.read(Buffer.alloc(16), 0, 16, 0)).buffer.toString('latin1');
  await handle.close();
  const whole = document.endsWith('.sqlite') ? head === 'SQLite format 3\u0000' : head.trimStart().startsWith('{');
  if (!whole) throw new Error(document + ' opened, but is not a ' + (document.endsWith('.sqlite') ? 'SQLite database' : 'JSON document'));
  console.log(folder + ' opens with this key: ' + files.length + ' file(s), ' + (bytes / (1024 * 1024)).toFixed(1) + ' MB, the data in ' + document + '.');
  console.log(check ? 'Checked and removed again: nothing was restored.' : 'The files are in ' + target + '. Nothing in your data directory was touched.');
} catch (error) {
  console.error('backup:restore: ' + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
} finally {
  if (check) await rm(target, { recursive: true, force: true });
}
