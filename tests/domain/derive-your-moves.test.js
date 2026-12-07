/**
 * Your move (ADR 0096): what only you can do on the Mac, derived from the run
 * log, the waiting voice notes and which settings are present. A pure
 * derivation: nothing here runs a program.
 */

import { describe, expect, it } from 'vitest';

import { yourMoves } from '@/lib/domain/derive/your-moves.js';
import { RUN_REASONS } from '@/personalos.config.js';

const ALL_SET = Object.freeze({ calendar: true, backup: true, telegram: true, voice: true, model: true });
const REPOSITORY = '/Users/me/Personal OS';

/**
 * @param {string} schedule
 * @param {'ok'|'failed'|'skipped'} outcome
 * @param {string} reason
 * @param {number} minute
 */
function run(schedule, outcome, reason = '', minute = 0) {
  return /** @type {any} */ ({ schedule, outcome, reason, startedAt: new Date(Date.UTC(2026, 11, 7, 7, minute)).toISOString() });
}

/** @param {Partial<Parameters<typeof yourMoves>[0]>} over */
function moves(over = {}) {
  return yourMoves({ runs: [], settings: ALL_SET, waitingVoiceNotes: 0, repository: REPOSITORY, ...over });
}

/** @param {ReturnType<typeof yourMoves>} list */
const ids = (list) => list.map((move) => move.id);

describe('yourMoves', () => {
  it('is nothing when everything is set up and nothing failed', () => {
    expect(moves({ runs: [run('sync-scalable', 'ok'), run('nightly-backup', 'ok'), run('sync-calendar', 'ok')] })).toEqual([]);
  });

  it('asks for sc login when the last Scalable sync was refused for the login', () => {
    const [move] = moves({ runs: [run('sync-scalable', 'failed', RUN_REASONS.needsLogin)] });
    expect(move.id).toBe('scalable-login');
    expect(move.kind).toBe('fix');
    // The login waits for the browser: a step of its own, nothing pasted after it.
    expect(move.steps[0].command).toBe('sc login');
    expect(move.steps[1].command).toContain('npm run sync:scalable');
  });

  it('reads only the newest run: a sync that worked since clears the login', () => {
    const runs = [run('sync-scalable', 'failed', RUN_REASONS.needsLogin, 0), run('sync-scalable', 'ok', '', 5)];
    expect(moves({ runs })).toEqual([]);
    // Out of order in the log, still the newest by when it started.
    expect(moves({ runs: [...runs].reverse() })).toEqual([]);
  });

  it('says why another Scalable failure happened and how to run it again', () => {
    const [move] = moves({ runs: [run('sync-scalable', 'failed', 'sc timed out')] });
    expect(move.id).toBe('scalable-failed');
    expect(move.why).toContain('sc timed out');
  });

  it('asks to install sc when the sync was skipped for not finding it', () => {
    expect(ids(moves({ runs: [run('sync-scalable', 'skipped', RUN_REASONS.notConfigured)] }))).toEqual(['scalable-install']);
  });

  it('asks for the backup folder while PERSONALOS_BACKUP_DIR is not set', () => {
    const [move] = moves({ settings: { ...ALL_SET, backup: false }, runs: [run('nightly-backup', 'skipped', RUN_REASONS.backupDirNotSet)] });
    expect(move.id).toBe('backup-setup');
    expect(move.steps[0].command).toContain('PERSONALOS_BACKUP_DIR=$HOME/PersonalOS-backups');
    expect(move.steps[0].command).toContain('launchctl kickstart -k');
  });

  it('lists a failure before what is not set up', () => {
    const list = moves({
      settings: { ...ALL_SET, calendar: false, telegram: false },
      runs: [run('nightly-backup', 'failed', 'the copy failed: EACCES')],
    });
    expect(ids(list)).toEqual(['backup-failed', 'calendar-setup', 'telegram-setup']);
  });

  it('runs the calendar sync again after it failed', () => {
    expect(ids(moves({ runs: [run('sync-calendar', 'failed', 'HTTP 404')] }))).toEqual(['calendar-failed']);
  });

  it('files waiting voice notes once voice is set up, or counts them in the setup', () => {
    expect(ids(moves({ waitingVoiceNotes: 2 }))).toEqual(['voice-waiting']);
    const [setup] = moves({ settings: { ...ALL_SET, voice: false }, waitingVoiceNotes: 2 });
    expect(setup.id).toBe('voice-setup');
    expect(setup.why).toContain('2 notes waiting');
    expect(setup.steps.at(-1)?.command).toContain('npm run voice:file');
  });

  it('asks for the model key while it is missing', () => {
    expect(ids(moves({ settings: { ...ALL_SET, model: false } }))).toEqual(['model-setup']);
  });

  it('runs a script that writes with the server stopped, from the repository', () => {
    const [move] = moves({ runs: [run('sync-calendar', 'failed', 'x')] });
    expect(move.steps[0].command?.split('\n')).toEqual([
      "cd '/Users/me/Personal OS'",
      'launchctl bootout gui/$(id -u)/personalos.serve',
      'npm run sync:calendar',
      'launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/personalos.serve.plist',
    ]);
  });

  it('never puts a comment in a command: zsh does not take one at the prompt', () => {
    const list = moves({
      settings: { calendar: false, backup: false, telegram: false, voice: false, model: false },
      runs: [run('sync-scalable', 'failed', RUN_REASONS.needsLogin)],
      waitingVoiceNotes: 1,
    });
    const lines = list.flatMap((move) => move.steps.flatMap((step) => (step.command ?? '').split('\n')));
    expect(lines.filter((line) => line.trimStart().startsWith('#'))).toEqual([]);
  });

  it('quotes a repository path with a quote in it', () => {
    const [move] = moves({ repository: "/Users/me/it's", runs: [run('sync-calendar', 'failed', 'x')] });
    expect(move.steps[0].command?.split('\n')[0]).toBe("cd '/Users/me/it'\\''s'");
  });
});

describe('a setting asked at the prompt', () => {
  it('is the last line of its block, so no pasted line answers the prompt', () => {
    const [calendar] = moves({ settings: { ...ALL_SET, calendar: false } });
    const lines = calendar.steps[1].command?.split('\n') ?? [];
    expect(lines).toHaveLength(2);
    expect(lines[1]).toBe(
      "printf 'iCal address: ' && read -r value && printf '\\n%s\\n' \"GOOGLE_CALENDAR_ICAL_URL=$value\" >> .env.local && launchctl kickstart -k gui/$(id -u)/personalos.serve"
    );
  });
});
