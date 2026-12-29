/**
 * Your move (ADR 0096): what only you can do on the Mac for the parts that
 * run on their own to work -- a login that expired, a line missing from
 * `.env.local`, a sync to run again -- each with the exact commands to paste
 * in Terminal.
 *
 * Derived on each read from saved values only (rule 3): the run log, the
 * voice notes still waiting, and which settings are present. Nothing here
 * runs a program, asks `sc` or reads a file: a move disappears when the run
 * after it works or the setting is in place, never because it was ticked.
 *
 * The commands are plain lines with no comments, since zsh does not take a
 * `#` typed at the prompt; a step that waits for you (`sc login` opens the
 * browser) is a step of its own, so pasting the next one never answers it,
 * and a value asked at the prompt is the last line of its block.
 */

import { RUN_REASONS } from '../../../personalos.config.js';

/** The launchd label `npm run serve` runs under (lib/launchd.js). */
const SERVE = 'gui/$(id -u)/personalos.serve';
const STOP_SERVE = 'launchctl bootout ' + SERVE;
const START_SERVE = 'launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/personalos.serve.plist';
const RESTART_SERVE = 'launchctl kickstart -k ' + SERVE;

/** Where the Scalable CLI is downloaded from. */
const SC_RELEASES = 'https://github.com/ScalableCapital/scalable-cli/releases/latest';

/**
 * @typedef {object} MoveStep
 * @property {string} text what the step is, one sentence
 * @property {string | null} command the lines to paste in Terminal, null when
 *   the step is done somewhere else
 *
 * @typedef {object} YourMove
 * @property {string} id stable, one per kind of move
 * @property {'fix' | 'setup'} kind `fix`: something that ran and needs you;
 *   `setup`: something that never ran because it is not set up
 * @property {string} title
 * @property {string} why what the system saw, one sentence
 * @property {MoveStep[]} steps in order
 *
 * @typedef {object} MoveSettings which settings are present; never their values
 * @property {boolean} calendar GOOGLE_CALENDAR_ICAL_URL
 * @property {boolean} backup PERSONALOS_BACKUP_DIR
 * @property {boolean} telegram TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID
 * @property {boolean} voice WHISPER_MODEL
 * @property {boolean} model ANTHROPIC_API_KEY
 */

/**
 * The newest run of a subject, any outcome.
 *
 * @param {readonly import('../types.js').Run[]} runs
 * @param {string} subject
 * @returns {import('../types.js').Run | null}
 */
function lastRun(runs, subject) {
  let newest = null;
  for (const run of runs) {
    if (run.schedule !== subject) continue;
    if (newest === null || Date.parse(run.startedAt) > Date.parse(newest.startedAt)) newest = run;
  }
  return newest;
}

/**
 * A script that writes the data, run with the server stopped (ADR 0011): the
 * server is stopped, the script runs, the server starts again.
 *
 * @param {string} cd
 * @param {string} script
 * @returns {string}
 */
function withServerStopped(cd, script) {
  return [cd, STOP_SERVE, script, START_SERVE].join('\n');
}

/**
 * A setting asked for at the prompt, added to `.env.local`, then the server
 * restarted so it reads it. One line after the `cd`, joined with `&&`: the
 * prompt waits for you, and no pasted line is left to answer it.
 *
 * @param {string} cd
 * @param {string} name
 * @param {string} prompt what to paste at the prompt
 * @returns {string}
 */
function askSetting(cd, name, prompt) {
  return [cd, ["printf '" + prompt + ": '", 'read -r value', appendLine('"' + name + '=$value"'), RESTART_SERVE].join(' && ')].join('\n');
}

/**
 * The shell line that appends a setting to `.env.local`, on a line of its
 * own even when the file does not end with a newline.
 *
 * @param {string} shellWord the setting, quoted for the shell
 * @returns {string}
 */
function appendLine(shellWord) {
  return "printf '\\n%s\\n' " + shellWord + ' >> .env.local';
}

/**
 * @param {string} path
 * @returns {string} the path quoted for the shell
 */
function quoted(path) {
  return "'" + path.replace(/'/g, "'\\''") + "'";
}

/**
 * @param {{
 *   runs: readonly import('../types.js').Run[],
 *   settings: MoveSettings,
 *   waitingVoiceNotes: number,
 *   repository: string,
 * }} inputs `waitingVoiceNotes`: kept and not filed yet; `repository`: the
 *   folder the server runs from, where `npm run` and `.env.local` are
 * @returns {YourMove[]} the fixes first, then what is not set up
 */
export function yourMoves({ runs, settings, waitingVoiceNotes, repository }) {
  const cd = 'cd ' + quoted(repository);
  /** @type {YourMove[]} */
  const fixes = [];
  /** @type {YourMove[]} */
  const setups = [];

  const scalable = lastRun(runs, 'sync-scalable');
  if (scalable !== null && scalable.outcome === 'failed' && scalable.reason === RUN_REASONS.needsLogin) {
    fixes.push({
      id: 'scalable-login',
      kind: 'fix',
      title: 'Log in to Scalable again',
      why: 'The last Scalable sync was refused: the login has expired.',
      steps: [
        { text: 'Log in. It opens the browser; finish there.', command: 'sc login' },
        { text: 'Then sync now, instead of waiting for Monday.', command: withServerStopped(cd, 'npm run sync:scalable') },
      ],
    });
  } else if (scalable !== null && scalable.outcome === 'failed') {
    fixes.push({
      id: 'scalable-failed',
      kind: 'fix',
      title: 'Run the Scalable sync again',
      why: 'The last Scalable sync failed: ' + scalable.reason,
      steps: [{ text: 'Run it by hand and read what it prints.', command: withServerStopped(cd, 'npm run sync:scalable') }],
    });
  } else if (scalable !== null && scalable.outcome === 'skipped' && scalable.reason === RUN_REASONS.notConfigured) {
    setups.push({
      id: 'scalable-install',
      kind: 'setup',
      title: 'Install the Scalable CLI',
      why: 'The Scalable sync was skipped: `sc` is not installed where the server looks.',
      steps: [
        { text: 'Download `sc` from ' + SC_RELEASES + ' and put it on your PATH.', command: null },
        { text: 'Log in. It opens the browser; finish there.', command: 'sc login' },
        { text: 'Then sync.', command: withServerStopped(cd, 'npm run sync:scalable') },
      ],
    });
  }

  const calendar = lastRun(runs, 'sync-calendar');
  if (!settings.calendar) {
    setups.push({
      id: 'calendar-setup',
      kind: 'setup',
      title: 'Connect the calendar',
      why: 'GOOGLE_CALENDAR_ICAL_URL is not set, so the calendar sync is skipped.',
      steps: [
        {
          text: 'In Google Calendar, Settings › your calendar › Integrate calendar, copy the "Secret address in iCal format".',
          command: null,
        },
        {
          text: 'Paste this, then the address when it asks. It is added to .env.local and the server restarts.',
          command: askSetting(cd, 'GOOGLE_CALENDAR_ICAL_URL', 'iCal address'),
        },
      ],
    });
  } else if (calendar !== null && calendar.outcome === 'failed') {
    fixes.push({
      id: 'calendar-failed',
      kind: 'fix',
      title: 'Run the calendar sync again',
      why: 'The last calendar sync failed: ' + calendar.reason,
      steps: [{ text: 'Run it by hand and read what it prints.', command: withServerStopped(cd, 'npm run sync:calendar') }],
    });
  }

  const backup = lastRun(runs, 'nightly-backup');
  if (!settings.backup) {
    setups.push({
      id: 'backup-setup',
      kind: 'setup',
      title: 'Turn on the nightly backup',
      why: 'PERSONALOS_BACKUP_DIR is not set, so every nightly backup is skipped.',
      steps: [
        {
          text: 'Make a folder outside the repository, name it in .env.local, and restart. This one is in your home: it protects against a mistake, not a lost Mac. For that, see "The nightly backup" in docs/development.md.',
          command: [cd, 'mkdir -p ~/PersonalOS-backups', appendLine('"PERSONALOS_BACKUP_DIR=$HOME/PersonalOS-backups"'), RESTART_SERVE].join('\n'),
        },
      ],
    });
  } else if (backup !== null && backup.outcome === 'failed') {
    fixes.push({
      id: 'backup-failed',
      kind: 'fix',
      title: 'Check the backup folder',
      why: 'The last nightly backup failed: ' + backup.reason,
      steps: [{ text: 'Check the folder in PERSONALOS_BACKUP_DIR exists and can be written. It runs again tonight.', command: null }],
    });
  }

  if (!settings.telegram) {
    setups.push({
      id: 'telegram-setup',
      kind: 'setup',
      title: 'Connect Telegram',
      why: 'TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID is not set, so the bot is off.',
      steps: [
        { text: 'Stop the server: only one listener per bot.', command: STOP_SERVE },
        { text: 'Run the setup and follow it. It prints two lines.', command: cd + '\nnpm run telegram:setup' },
        { text: 'Put the two lines in .env.local, then start the server.', command: START_SERVE },
      ],
    });
  }

  if (!settings.voice) {
    setups.push({
      id: 'voice-setup',
      kind: 'setup',
      title: 'Turn on voice',
      why:
        'WHISPER_MODEL is not set, so voice notes are not transcribed' +
        (waitingVoiceNotes > 0 ? ': ' + countNotes(waitingVoiceNotes) + ' waiting.' : '.'),
      steps: [
        {
          text: 'Install whisper.cpp and download the model.',
          command: [
            'brew install whisper-cpp ffmpeg',
            'mkdir -p ~/whisper-models',
            'curl -L -o ~/whisper-models/ggml-large-v3-turbo-q5_0.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin',
          ].join('\n'),
        },
        {
          text: 'Name the model and the programs in .env.local, and restart.',
          command: [
            cd,
            appendLine('"WHISPER_MODEL=$HOME/whisper-models/ggml-large-v3-turbo-q5_0.bin"'),
            appendLine('"WHISPER_CLI=$(brew --prefix)/bin/whisper-cli"'),
            appendLine('"FFMPEG=$(brew --prefix)/bin/ffmpeg"'),
            RESTART_SERVE,
          ].join('\n'),
        },
        ...(waitingVoiceNotes > 0
          ? [{ text: 'Then file the notes that waited.', command: withServerStopped(cd, 'npm run voice:file') }]
          : []),
      ],
    });
  } else if (waitingVoiceNotes > 0) {
    fixes.push({
      id: 'voice-waiting',
      kind: 'fix',
      title: 'File the voice notes that are waiting',
      why: countNotes(waitingVoiceNotes) + ' kept and not filed: the transcription failed or heard nothing.',
      steps: [{ text: 'Try them again; each is filed once.', command: withServerStopped(cd, 'npm run voice:file') }],
    });
  }

  if (!settings.model) {
    setups.push({
      id: 'model-setup',
      kind: 'setup',
      title: 'Add the Anthropic key',
      why: 'ANTHROPIC_API_KEY is not set: captures are filed by rules and questions are not answered.',
      steps: [
        {
          text: 'Paste this, then your key when it asks. It is added to .env.local and the server restarts.',
          command: askSetting(cd, 'ANTHROPIC_API_KEY', 'Anthropic key'),
        },
      ],
    });
  }

  return [...fixes, ...setups];
}

/**
 * @param {number} count
 * @returns {string}
 */
function countNotes(count) {
  return count === 1 ? '1 note' : count + ' notes';
}
