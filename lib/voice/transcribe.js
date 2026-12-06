/**
 * A voice note read into words on this machine (ADR 0093): ffmpeg turns
 * whatever was recorded into the 16 kHz mono WAV whisper.cpp reads, and
 * whisper.cpp writes the words. Nothing is sent anywhere.
 *
 * The programs are run with `execFile`, never through a shell, with every
 * argument a value of their own: a path cannot become a command.
 *
 * Plain Node, relative imports only.
 */

import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { limits } from '../../personalos.config.js';
import { errorMessage } from '../domain/error-message.js';

/**
 * @typedef {{ ok: true, text: string }
 *   | { ok: false, reason: 'not-configured' | 'failed', error: string }} Transcription
 *   `text` is trimmed and may be empty: a note with nothing said
 */

/**
 * Runs a program and resolves with what it wrote to stdout.
 *
 * @typedef {(program: string, args: string[], options: { timeoutMs: number }) => Promise<string>} Run
 */

/** @type {Run} */
function runProgram(program, args, { timeoutMs }) {
  return new Promise((resolve, reject) => {
    execFile(program, args, { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        // The last line the program wrote says more than "exit code 1".
        const said = String(stderr).trim().split('\n').pop();
        reject(new Error(path.basename(program) + ' failed' + (said ? ': ' + said : ': ' + error.message)));
        return;
      }
      resolve(String(stdout));
    });
  });
}

/**
 * The words whisper.cpp printed, as one text: one segment to a line, each
 * with the space it starts with, and a line in brackets for what is not
 * speech -- "[BLANK_AUDIO]", "[Music]" -- which is dropped.
 *
 * @param {string} printed
 * @returns {string}
 */
export function wordsOf(printed) {
  return printed
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !/^[[(].*[\])]$/.test(line))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Transcribes one audio file. Never rejects: a program missing, failing or
 * running too long is `failed`, a model file not set is `not-configured`.
 *
 * @param {string} audioFile the kept note
 * @param {object} options
 * @param {import('../config/variables.js').VoiceSettings} options.settings
 * @param {Run} [options.run] for tests
 * @returns {Promise<Transcription>}
 */
export async function transcribe(audioFile, { settings, run = runProgram }) {
  if (settings.whisperModel === null) {
    return { ok: false, reason: 'not-configured', error: 'No transcription model is set (WHISPER_MODEL).' };
  }
  const started = Date.now();
  const left = () => Math.max(1, limits.voiceTranscribeTimeoutMs - (Date.now() - started));
  const scratch = await mkdtemp(path.join(tmpdir(), 'personalos-voice-'));
  try {
    const wav = path.join(scratch, 'note.wav');
    await run(
      settings.ffmpeg,
      ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y', '-i', audioFile, '-t', String(limits.voiceMaxSeconds), '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wav],
      { timeoutMs: left() }
    );
    const printed = await run(
      settings.whisperCli,
      ['-m', settings.whisperModel, '-l', settings.language, '-nt', '-np', '-f', wav],
      { timeoutMs: left() }
    );
    return { ok: true, text: wordsOf(printed) };
  } catch (error) {
    return { ok: false, reason: 'failed', error: errorMessage(error) };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
