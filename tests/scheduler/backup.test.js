/**
 * The nightly backup (#288), against a real store and temporary directories:
 * the data directory it reads, the destination it writes.
 */

import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

/** @type {string} */
let dataDir;
/** @type {string} */
let destination;
/** @type {typeof import('@/lib/store.js')} */
let store;
/** @type {typeof import('@/lib/scheduler/backup.js')} */
let backup;

const NOW = new Date('2026-11-21T02:00:00Z');

/** @param {Date} [now] */
function context(now = NOW) {
  return /** @type {any} */ ({ scheduleId: 'nightly-backup', startedBy: 'schedule', now, timezone: 'Europe/Rome', store });
}

beforeAll(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), 'personalos-backup-data-'));
  await cp('data/seed.json', path.join(dataDir, 'seed.json'));
  process.env.DATA_DIR = dataDir;
  store = await import('@/lib/store.js');
  backup = await import('@/lib/scheduler/backup.js');
});

afterAll(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

beforeEach(async () => {
  destination = await mkdtemp(path.join(tmpdir(), 'personalos-backup-dest-'));
  await rm(path.join(dataDir, 'finance'), { recursive: true, force: true });
  await mkdir(path.join(dataDir, 'finance', 'dumps'), { recursive: true });
  await writeFile(path.join(dataDir, 'finance', 'dumps', 'march.json'), '{"month":"march"}');
  await rm(path.join(dataDir, 'voice'), { recursive: true, force: true });
  await mkdir(path.join(dataDir, 'voice', '2026', '2026-03-01'), { recursive: true });
  await writeFile(path.join(dataDir, 'voice', '2026', '2026-03-01', 'note.webm'), 'audio');
  await store.getRuns(); // make sure the working document exists
});

describe('the nightly backup job', () => {
  it('copies the data file, the finance and the voice folders to a folder named for the day', async () => {
    const result = await backup.createBackupJob(() => destination)(context());

    expect(result).toMatchObject({ wrote: { backups: 1, backupsKept: 1, backupsRemoved: 0 } });
    const folder = path.join(destination, 'personalos-backup-2026-11-21');
    const copy = JSON.parse(await readFile(path.join(folder, 'personalos.json'), 'utf8'));
    expect(copy.schemaVersion).toBeTypeOf('number');
    expect(await readFile(path.join(folder, 'finance', 'dumps', 'march.json'), 'utf8')).toBe('{"month":"march"}');
    expect(await readFile(path.join(folder, 'voice', '2026', '2026-03-01', 'note.webm'), 'utf8')).toBe('audio');
  });

  it('with a key, leaves only sealed files in the destination, which open to the originals', async () => {
    const key = 'a key long enough to be one, 0109';
    const result = await backup.createBackupJob(() => destination, () => key)(context());

    expect(result).toMatchObject({ wrote: { backups: 1, backupsSealed: 1 } });
    const folder = path.join(destination, 'personalos-backup-2026-11-21');
    const names = (await readdir(folder, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile()).map((entry) => entry.name).sort();
    expect(names).toEqual(['README.txt', 'manifest.json.sealed', 'march.json.sealed', 'note.webm.sealed', 'personalos.json.sealed']);
    expect((await readFile(path.join(folder, 'finance', 'dumps', 'march.json.sealed'))).includes('march')).toBe(false);
    // Nothing in the clear is left where it was put together either.
    expect((await readdir(dataDir)).filter((name) => name.startsWith('.backup-staging-'))).toEqual([]);

    const { restoreBackup } = await import('@/lib/backup-restore.js');
    const restored = await mkdtemp(path.join(tmpdir(), 'personalos-backup-restored-'));
    const report = await restoreBackup(folder, restored, key);
    expect(report.files.sort()).toEqual(['finance/dumps/march.json', 'personalos.json', 'voice/2026/2026-03-01/note.webm']);
    expect(await readFile(path.join(restored, 'finance', 'dumps', 'march.json'), 'utf8')).toBe('{"month":"march"}');
    expect(JSON.parse(await readFile(path.join(restored, 'personalos.json'), 'utf8')).schemaVersion).toBeTypeOf('number');
    await expect(restoreBackup(folder, await mkdtemp(path.join(tmpdir(), 'personalos-backup-wrong-')), 'not the key it was sealed with')).rejects.toThrow(/does not open with this key/);
  });

  it('reads the folder named before --check, and the one before --to', async () => {
    const { parseRestoreArgs } = await import('@/lib/backup-restore.js');
    expect(parseRestoreArgs(['some/folder', '--check'])).toEqual({ folder: 'some/folder', check: true, to: null });
    expect(parseRestoreArgs(['--check', 'some/folder'])).toEqual({ folder: 'some/folder', check: true, to: null });
    expect(parseRestoreArgs(['--check'])).toEqual({ folder: null, check: true, to: null });
    expect(parseRestoreArgs(['some/folder', '--to', 'out'])).toEqual({ folder: 'some/folder', check: false, to: 'out' });
    expect(parseRestoreArgs(['--to', 'out'])).toEqual({ folder: null, check: false, to: 'out' });
    for (const bad of [[], ['--check', '--to', 'out'], ['--to'], ['a', 'b', '--check'], ['--check', '--other']]) expect(parseRestoreArgs(bad)).toBeNull();
  });

  it('refuses a sealed copy with a file missing, changed for another, or added', async () => {
    const key = 'a key long enough to be one, 0109';
    const { restoreBackup } = await import('@/lib/backup-restore.js');
    const fresh = async () => mkdtemp(path.join(tmpdir(), 'personalos-backup-list-'));
    const folder = path.join(destination, 'personalos-backup-2026-11-21');
    const make = () => backup.createBackupJob(() => destination, () => key)(context());

    await make();
    expect((await restoreBackup(folder, await fresh(), key)).warnings).toEqual([]);
    const voice = path.join(folder, 'voice', '2026', '2026-03-01', 'note.webm.sealed');
    const march = path.join(folder, 'finance', 'dumps', 'march.json.sealed');

    await rm(voice);
    await expect(restoreBackup(folder, await fresh(), key)).rejects.toThrow(/voice\/2026\/2026-03-01\/note\.webm is missing/);

    await make();
    await cp(march, voice);
    await expect(restoreBackup(folder, await fresh(), key)).rejects.toThrow(/note\.webm is not the file that was backed up/);

    await make();
    await cp(march, path.join(folder, 'finance', 'extra.json.sealed'));
    await expect(restoreBackup(folder, await fresh(), key)).rejects.toThrow(/finance\/extra\.json is not in the backup's list/);
  });

  it('still opens a sealed copy made before the list existed, and says so', async () => {
    const key = 'a key long enough to be one, 0109';
    await backup.createBackupJob(() => destination, () => key)(context());
    const folder = path.join(destination, 'personalos-backup-2026-11-21');
    await rm(path.join(folder, 'manifest.json.sealed'));

    const { restoreBackup } = await import('@/lib/backup-restore.js');
    const report = await restoreBackup(folder, await mkdtemp(path.join(tmpdir(), 'personalos-backup-old-')), key);
    expect(report.files).toHaveLength(3);
    expect(report.warnings).toEqual([expect.stringContaining('no list of its files')]);
  });

  it('refuses to restore a copy with a file that is only in the cloud', async () => {
    const key = 'a key long enough to be one, 0109';
    await backup.createBackupJob(() => destination, () => key)(context());
    const folder = path.join(destination, 'personalos-backup-2026-11-21');
    await rm(path.join(folder, 'finance', 'dumps', 'march.json.sealed'));
    await writeFile(path.join(folder, 'finance', 'dumps', '.march.json.sealed.icloud'), 'stub');

    const { restoreBackup } = await import('@/lib/backup-restore.js');
    await expect(restoreBackup(folder, await mkdtemp(path.join(tmpdir(), 'personalos-backup-stub-')), key)).rejects.toThrow(/only in the cloud/);
  });

  it('fails the run, and writes nothing, when the key is too short to be one', async () => {
    const result = await backup.createBackupJob(() => destination, () => 'short')(context());

    expect(result).toMatchObject({ outcome: 'failed', reason: expect.stringContaining('PERSONALOS_BACKUP_KEY is shorter') });
    expect(await readdir(destination)).toEqual([]);
  });

  it('without a key, says the copy was not sealed', async () => {
    expect(await backup.createBackupJob(() => destination)(context())).toMatchObject({ wrote: { backups: 1, backupsSealed: 0 } });
  });

  it('names the folder for the day in the timezone, not in UTC', async () => {
    await backup.createBackupJob(() => destination)(context(new Date('2026-11-20T23:30:00Z')));

    expect(await readdir(destination)).toEqual(['personalos-backup-2026-11-21']);
  });

  it('leaves one folder when it runs twice the same day, holding the latest', async () => {
    const job = backup.createBackupJob(() => destination);
    await job(context());
    await writeFile(path.join(dataDir, 'finance', 'dumps', 'april.json'), '{}');
    await job(context(new Date('2026-11-21T10:00:00Z')));

    expect(await readdir(destination)).toEqual(['personalos-backup-2026-11-21']);
    expect(await readdir(path.join(destination, 'personalos-backup-2026-11-21', 'finance', 'dumps'))).toEqual(['april.json', 'march.json']);
  });

  it('works when there is no finance or voice folder yet', async () => {
    await rm(path.join(dataDir, 'finance'), { recursive: true, force: true });
    await rm(path.join(dataDir, 'voice'), { recursive: true, force: true });
    const result = await backup.createBackupJob(() => destination)(context());

    expect(result).not.toHaveProperty('outcome');
    expect(await readdir(path.join(destination, 'personalos-backup-2026-11-21'))).toEqual(['personalos.json']);
  });

  it('is a skipped run when no destination is configured', async () => {
    const result = await backup.createBackupJob(() => null)(context());

    expect(result).toMatchObject({ outcome: 'skipped' });
    expect(/** @type {any} */ (result).reason).toMatch(/PERSONALOS_BACKUP_DIR/);
  });

  it('prunes what retention drops, reports the counts, and never touches a foreign folder', async () => {
    for (const day of ['2026-08-05', '2026-08-06', '2026-11-01']) {
      await mkdir(path.join(destination, 'personalos-backup-' + day));
    }
    await mkdir(path.join(destination, 'holiday photos'));
    await mkdir(path.join(destination, '2026-08-06'));

    const result = await backup.createBackupJob(() => destination)(context());

    // Aug 5 is August's earliest copy and is kept; Aug 6 goes.
    expect(result).toMatchObject({ wrote: { backups: 1, backupsKept: 3, backupsRemoved: 1 } });
    expect((await readdir(destination)).sort()).toEqual([
      '2026-08-06',
      'holiday photos',
      'personalos-backup-2026-08-05',
      'personalos-backup-2026-11-01',
      'personalos-backup-2026-11-21',
    ]);
  });

  it('a failed copy prunes nothing and is a failed run', async () => {
    await mkdir(path.join(destination, 'personalos-backup-2026-08-06'));
    // A file where the destination should be a directory.
    const blocked = path.join(destination, 'not-a-directory');
    await writeFile(blocked, 'x');

    const result = await backup.createBackupJob(() => blocked)(context());

    expect(result).toMatchObject({ outcome: 'failed' });
    expect(await readdir(destination)).toContain('personalos-backup-2026-08-06');
  });

  it('a write racing the backup yields a complete, parseable copy', async () => {
    const writes = Array.from({ length: 25 }, (_, index) =>
      store.recordRun({
        schedule: 'prune-runs',
        startedBy: 'user',
        engine: 'script',
        outcome: 'ok',
        startedAt: new Date(NOW.getTime() + index * 1000).toISOString(),
        durationMs: 5,
      })
    );
    const [result] = await Promise.all([backup.createBackupJob(() => destination)(context()), ...writes]);

    expect(result).not.toHaveProperty('outcome');
    const copy = JSON.parse(await readFile(path.join(destination, 'personalos-backup-2026-11-21', 'personalos.json'), 'utf8'));
    expect(Array.isArray(copy.runs)).toBe(true);
  });
});

describe('the backup destination', () => {
  it('is refused unless it is an absolute path', async () => {
    await expect(store.backupTo('relative/dir', 'personalos-backup-2026-11-21')).rejects.toThrow(/absolute/);
    await expect(store.listBackups('relative/dir')).rejects.toThrow(/absolute/);
    await expect(store.removeBackups('relative/dir', [])).rejects.toThrow(/absolute/);
  });
});
