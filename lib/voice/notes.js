/**
 * A voice note, from the bytes recorded to a filed capture (ADR 0093).
 *
 * The audio is written first, under `<DATA_DIR>/voice/YYYY/YYYY-MM-DD/`,
 * and recorded in the store; only then is it transcribed. A transcription
 * that fails, is not configured or hears nothing leaves the note kept and
 * unfiled -- the voice twin of a capture saved `unclassified` (rule 2) --
 * and `fileWaitingVoiceNotes` (`npm run voice:file`) files it later.
 *
 * The words become a capture through `fileCapture`, the one entry point
 * every surface uses, with the note's clientId, or `voice:<note id>` when
 * the surface sent none: a second try after a crash between the capture and
 * the link files nothing twice. The capture links to the note it was
 * transcribed from, `derived_from` (rule 7: the original is never lost).
 *
 * Plain Node, relative imports only.
 */

import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { limits, VOICE_AUDIO_TYPES } from '../../personalos.config.js';
import { fileCapture } from '../capture.js';
import { env } from '../config/env.js';
import { toDayKey } from '../domain/dates.js';
import { errorMessage } from '../domain/error-message.js';
import { createLink, findCaptureByClientId, getVoiceNote, getVoiceNotes, keepVoiceNote, updateVoiceNote } from '../store.js';
import { transcribe } from './transcribe.js';

/** What a note with nothing said is marked with. */
export const NOTHING_SAID = 'Nothing was heard in this note.';

/**
 * @typedef {{ outcome: 'filed', text: string, noteId: string, receipt: import('../capture.js').CaptureReceipt }
 *   | { outcome: 'kept', noteId: string, reason: 'not-configured' | 'failed' | 'empty', error: string }} VoiceFiled
 *   `kept`: the audio is saved and nothing was filed from it yet
 */

/** @returns {string} */
export function voiceDirectory() {
  return path.join(path.resolve(env.dataDir), 'voice');
}

/**
 * The media type without its parameters, when it is one voice takes.
 *
 * @param {unknown} value
 * @returns {string | null}
 */
export function voiceMediaType(value) {
  if (typeof value !== 'string') return null;
  const type = value.split(';')[0].trim().toLowerCase();
  return Object.hasOwn(VOICE_AUDIO_TYPES, type) ? type : null;
}

/**
 * The clientId a note's capture is filed under.
 *
 * @param {import('../domain/types.js').VoiceNote} note
 */
function captureClientId(note) {
  return note.clientId ?? 'voice:' + note.id;
}

/**
 * Keeps a voice note -- the file, then its record -- and files it.
 * Rejects only when the audio cannot be kept: then nothing is saved and the
 * surface still holds the recording.
 *
 * @param {KeepInput} input already checked by the caller, except the audio
 * @param {{ transcribe?: typeof transcribe }} [options] for tests
 * @returns {Promise<VoiceFiled>}
 */
export async function fileVoiceNote(input, options = {}) {
  // A resend of a note already filed is answered from its capture, with no
  // transcription and nothing written.
  if (input.clientId !== undefined && input.clientId !== null) {
    const earlier = await findCaptureByClientId(input.origin, input.clientId);
    if (earlier !== null) {
      const receipt = await fileCapture({ text: earlier.text, origin: input.origin, clientId: input.clientId });
      const note = (await getVoiceNotes()).find((entry) => entry.origin === input.origin && entry.clientId === input.clientId);
      return { outcome: 'filed', text: earlier.text, noteId: note?.id ?? '', receipt };
    }
  }
  return fileKeptNote(await keepVoiceAudio(input), options);
}

/**
 * @typedef {object} KeepInput
 * @property {Uint8Array} audio
 * @property {string} mediaType one of VOICE_AUDIO_TYPES' keys
 * @property {string} origin one of CAPTURE_ORIGINS
 * @property {string | null} [saidAt] when it was recorded, null for now
 * @property {string | null} [clientId] the surface's own id for it (ADR 0033)
 */

/**
 * Writes the audio, then records the note. A second note with the same
 * origin and clientId writes a spare copy of the audio and answers with the
 * note first kept.
 *
 * @param {KeepInput} input
 * @returns {Promise<import('../domain/types.js').VoiceNote>}
 */
export async function keepVoiceAudio({ audio, mediaType, origin, saidAt = null, clientId = null }) {
  if (audio.byteLength === 0) throw new Error('the voice note is empty');
  if (audio.byteLength > limits.voiceMaxBytes) throw new Error('the voice note is larger than ' + limits.voiceMaxBytes + ' bytes');
  const extension = VOICE_AUDIO_TYPES[/** @type {keyof typeof VOICE_AUDIO_TYPES} */ (mediaType)];
  if (extension === undefined) throw new Error('not an audio type voice takes: ' + mediaType);

  const said = saidAt ?? new Date().toISOString();
  const day = toDayKey(new Date(said));
  const file = day.slice(0, 4) + '/' + day + '/' + randomUUID() + '.' + extension;
  const absolute = path.join(voiceDirectory(), file);
  await mkdir(path.dirname(absolute), { recursive: true });
  await writeFile(absolute, audio, { flag: 'wx' });
  return (await keepVoiceNote({ file, mediaType, origin, clientId, saidAt: said })).note;
}

/**
 * Reads a kept note into words. A failure, no model or nothing heard is
 * recorded on the note and answered as `kept`; never rejects for it.
 *
 * @param {import('../domain/types.js').VoiceNote} note
 * @param {{ transcribe?: typeof transcribe }} [options]
 * @returns {Promise<{ ok: true, text: string } | Extract<VoiceFiled, { outcome: 'kept' }>>}
 */
export async function hearVoiceNote(note, { transcribe: read = transcribe } = {}) {
  const heard = await read(path.join(voiceDirectory(), note.file), { settings: env.voice });
  if (heard.ok && heard.text !== '') return { ok: true, text: heard.text };
  const error = heard.ok ? NOTHING_SAID : heard.error;
  await updateVoiceNote(note.id, { failure: error }).catch(() => {});
  return { outcome: 'kept', noteId: note.id, reason: heard.ok ? 'empty' : heard.reason, error };
}

/**
 * Marks a note filed and links the record its words became to it,
 * `derived_from`. Enrichment: the record already holds the words, so a
 * failure here is logged, not thrown.
 *
 * @param {import('../domain/types.js').VoiceNote} note
 * @param {string | null} recordId
 */
export async function markVoiceNoteFiled(note, recordId) {
  try {
    if (recordId !== null) await createLink({ from: recordId, to: note.id, rel: 'derived_from', confidence: 1 });
    await updateVoiceNote(note.id, { filedAt: new Date().toISOString(), failure: null });
  } catch (error) {
    console.error('[voice] filed ' + note.id + ' but could not mark it: ' + errorMessage(error));
  }
}

/**
 * Transcribes a kept note and files its words as a capture: the step after
 * keeping, and the whole of a later try.
 *
 * @param {import('../domain/types.js').VoiceNote} note
 * @param {{ transcribe?: typeof transcribe }} [options]
 * @returns {Promise<VoiceFiled>}
 */
export async function fileKeptNote(note, options = {}) {
  const clientId = captureClientId(note);
  const earlier = await findCaptureByClientId(note.origin, clientId);
  /** @type {string} */
  let text;
  if (earlier !== null) {
    text = earlier.text;
  } else {
    const heard = await hearVoiceNote(note, options);
    if (!('ok' in heard)) return heard;
    text = heard.text;
  }

  const receipt = await fileCapture({ text, origin: note.origin, saidAt: note.saidAt, clientId });
  // A link or a mark that fails leaves a note `voice:file` looks at again,
  // and that look files nothing twice.
  const capture = await findCaptureByClientId(note.origin, clientId).catch(() => null);
  await markVoiceNoteFiled(note, capture?.id ?? null);
  return { outcome: 'filed', text, noteId: note.id, receipt };
}

/**
 * Files every kept note not filed yet, oldest first: a model file set after
 * notes were kept, a transcription that failed. A note with nothing said is
 * tried again too -- it costs a transcription, and it is never lost.
 *
 * @param {{ transcribe?: typeof transcribe }} [options]
 * @returns {Promise<VoiceFiled[]>}
 */
export async function fileWaitingVoiceNotes(options = {}) {
  /** @type {VoiceFiled[]} */
  const results = [];
  for (const note of await getVoiceNotes()) {
    if (note.filedAt !== null) continue;
    const current = await getVoiceNote(note.id);
    if (current === null || current.filedAt !== null) continue;
    results.push(await fileKeptNote(current, options));
  }
  return results;
}

/**
 * A spoken question read into words, and nothing kept (ADR 0095): a
 * question is never stored (ADR 0028), so neither is the audio it was asked
 * in. The audio goes to a scratch folder and is removed whatever happens.
 *
 * @param {Uint8Array} audio
 * @param {string} mediaType one of VOICE_AUDIO_TYPES' keys
 * @param {{ transcribe?: typeof transcribe }} [options]
 * @returns {Promise<import('./transcribe.js').Transcription>}
 */
export async function hearQuestion(audio, mediaType, { transcribe: read = transcribe } = {}) {
  const extension = VOICE_AUDIO_TYPES[/** @type {keyof typeof VOICE_AUDIO_TYPES} */ (mediaType)];
  if (extension === undefined) throw new Error('not an audio type voice takes: ' + mediaType);
  if (audio.byteLength === 0 || audio.byteLength > limits.voiceMaxBytes) throw new Error('the question is empty or too large');
  const scratch = await mkdtemp(path.join(tmpdir(), 'personalos-question-'));
  try {
    const file = path.join(scratch, 'question.' + extension);
    await writeFile(file, audio);
    return await read(file, { settings: env.voice });
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
