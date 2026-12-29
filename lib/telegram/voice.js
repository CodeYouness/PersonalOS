/**
 * What a voice note sent to the chat becomes (ADR 0094): downloaded from
 * Telegram, kept and transcribed on this machine (ADR 0093), then filed as
 * a text would be -- a capture, or, when it replies to an evening reminder,
 * that day's open answer. The reply says what was heard, then where it went.
 *
 * Filed once per update, as a text is: the note, its capture or its journal
 * entry carry `telegram:<update id>` as their `clientId`. An update
 * delivered again after a crash finds what was already done and downloads
 * nothing it already has.
 *
 * A note downloaded and kept but not transcribed waits for
 * `npm run voice:file`, which files it as a capture -- even one that
 * replied to a reminder: the reply is not part of the note.
 */

import { limits } from '../../personalos.config.js';
import { answerCheckin } from '../checkin/day.js';
import { readOpenAnswer } from '../checkin/interpret.js';
import { findCaptureByClientId, findJournalEntryByClientId, getVoiceNotes } from '../store.js';
import { fileKeptNote, fileVoiceNote, hearVoiceNote, keepVoiceAudio, markVoiceNoteFiled, voiceMediaType } from '../voice/notes.js';
import { reminderDayOf } from './reminder-runs.js';
import { captureReply, heardReply, TELEGRAM_TEXTS } from './texts.js';
import { TelegramError } from './transport.js';

const ORIGIN = 'telegram';

/**
 * @param {object} options
 * @param {(fileId: string, maxBytes: number) => Promise<Uint8Array>} options.download
 * @param {{ transcribe?: typeof import('../voice/transcribe.js').transcribe }} [options.voice] for tests
 * @returns {(voice: import('./channel.js').TelegramVoice) => Promise<string>}
 */
export function makeTelegramVoiceHandler({ download, voice = {} }) {
  return async function handleTelegramVoice({ updateId, fileId, mediaType, replyTo, sentAt = null }) {
    const clientId = ORIGIN + ':' + updateId;
    const day = await reminderDayOf(replyTo);

    // Done already: answered from what was filed.
    if (day !== null && (await findJournalEntryByClientId(clientId)) !== null) return TELEGRAM_TEXTS.replyFiled;
    const filed = await findCaptureByClientId(ORIGIN, clientId);
    if (filed !== null) return heardReply(filed.text) + '\n' + captureReply(filed.destination, filed.route);

    // Kept already, by a try that died before it filed: no second download.
    let note = (await getVoiceNotes()).find((entry) => entry.origin === ORIGIN && entry.clientId === clientId) ?? null;
    if (note === null) {
      const type = voiceMediaType(mediaType);
      if (type === null) return TELEGRAM_TEXTS.voiceNotTaken;
      /** @type {Uint8Array} */
      let audio;
      try {
        audio = await download(fileId, limits.voiceMaxBytes);
      } catch (error) {
        // Telegram said no: asking again gets the same answer. A lost
        // connection is thrown, so the update stays and comes back.
        if (error instanceof TelegramError && error.status === 413) return TELEGRAM_TEXTS.voiceTooLarge;
        if (error instanceof TelegramError && error.status !== null && error.status >= 400 && error.status < 500) {
          return TELEGRAM_TEXTS.voiceNotTaken;
        }
        throw error;
      }
      if (day === null) return captureReplyOf(await fileVoiceNote({ audio, mediaType: type, origin: ORIGIN, saidAt: sentAt, clientId }, voice));
      note = await keepVoiceAudio({ audio, mediaType: type, origin: ORIGIN, saidAt: sentAt, clientId });
    } else if (day === null) {
      return captureReplyOf(await fileKeptNote(note, voice));
    }

    // A reply to the evening reminder: the day's open answer.
    const heard = await hearVoiceNote(note, voice);
    if (!('ok' in heard)) return heard.reason === 'empty' ? TELEGRAM_TEXTS.voiceEmpty : TELEGRAM_TEXTS.voiceKept;
    const { lines } = await answerCheckin(/** @type {string} */ (day), [{ questionId: 'open', value: { text: heard.text } }], { readOpenAnswer, clientId });
    const entry = await findJournalEntryByClientId(clientId);
    if (entry !== null) await markVoiceNoteFiled(note, entry.id);
    const reply = lines[0]?.status === 'done' ? TELEGRAM_TEXTS.replyFiled : TELEGRAM_TEXTS.replyNotFiled;
    const proposal = lines.some((line) => line.status === 'proposed') ? ' ' + TELEGRAM_TEXTS.proposalWaiting : '';
    return heardReply(heard.text) + '\n' + reply + proposal;
  };
}

/**
 * @param {import('../voice/notes.js').VoiceFiled} result
 * @returns {string}
 */
function captureReplyOf(result) {
  if (result.outcome === 'kept') return result.reason === 'empty' ? TELEGRAM_TEXTS.voiceEmpty : TELEGRAM_TEXTS.voiceKept;
  const reply = heardReply(result.text) + '\n' + captureReply(result.receipt.destination, result.receipt.route);
  return result.receipt.proposal === null ? reply : reply + ' ' + TELEGRAM_TEXTS.proposalWaiting;
}
