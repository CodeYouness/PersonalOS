/**
 * The capture bar's one piece of I/O, kept out of the component so it is
 * testable with a mocked `fetch` instead of a browser. Never throws: every
 * outcome, including a network failure, becomes an action the reducer
 * already knows how to handle.
 */

import { limits } from '@/personalos.config.js';

import { readRead, readSummarised } from './answerNotes.js';

/**
 * @param {string} text
 * @param {typeof fetch} [fetchImpl]
 * @param {string} [destination] chosen up front, skipping classification --
 *   the Nutrition card's box sends `nutrition`
 * @returns {Promise<import('./captureBarReducer.js').CaptureBarAction>}
 */
export async function submitCapture(text, fetchImpl = fetch, destination) {
  try {
    const response = await fetchImpl('/api/capture', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, destination }),
    });
    const body = await response.json();
    if (!response.ok) {
      return { type: 'requestFailed', error: body.error ?? 'Something went wrong' };
    }
    return { type: 'receiptReceived', receipt: body };
  } catch {
    return { type: 'requestFailed', error: 'Could not reach the server' };
  }
}

/** What a 200 from the questions route may say; anything else is not trusted. */
const ANSWER_OUTCOMES = ['answer', 'not-in-data', 'no-model', 'too-large'];

const FAILED_MESSAGE = "The model didn't answer.";
const TIMEOUT_MESSAGE = 'The model took too long to answer.';

/**
 * Why a question cannot be sent, or null. Only its length: the bar never
 * judges what a question says. Checked before anything is sent, so a draft
 * that is too long stays in the input to be shortened, not lost behind a
 * panel whose retry would fail the same way.
 *
 * @param {string} question trimmed
 * @returns {string | null}
 */
export function questionProblem(question) {
  return question.length > limits.questionMaxChars
    ? 'That question is too long: at most ' + limits.questionMaxChars + ' characters.'
    : null;
}

/**
 * Ask the questions route. Called only in Ask mode -- the bar picks this or
 * `submitCapture` by mode, never by what the sentence says, and never both.
 * Every failure (the model, a 400, the network, a body that is not JSON)
 * becomes `questionFailed`, which the panel offers to retry.
 *
 * Gives up after `timeoutMs`: the bar is locked while a question is in
 * flight, so one that never settles must end as a failure, not a wedge.
 *
 * @param {string} question
 * @param {typeof fetch} [fetchImpl]
 * @param {number} [timeoutMs]
 * @returns {Promise<import('./captureBarReducer.js').CaptureBarAction>}
 */
export async function submitQuestion(question, fetchImpl = fetch, timeoutMs = limits.questionTimeoutMs) {
  try {
    const response = await fetchImpl('/api/questions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = await response.json();
    if (!response.ok) {
      const message = stringOr(body?.message, FAILED_MESSAGE);
      // A 400 says the question itself was refused: sending it again repeats it.
      return response.status === 400
        ? { type: 'questionFailed', message, retryable: false }
        : { type: 'questionFailed', message };
    }
    if (!ANSWER_OUTCOMES.includes(body?.outcome)) {
      return { type: 'questionFailed', message: FAILED_MESSAGE };
    }
    // too-large is an honest answer, like no-model: nothing was asked, so
    // nothing failed and there is nothing to retry.
    if (body.outcome === 'no-model' || body.outcome === 'too-large') {
      return { type: 'answerReceived', result: { outcome: body.outcome } };
    }
    // What was summarised comes with the answer and with "not in your data":
    // a "not in your data" over a summarised archive must say what was not read.
    if (body.outcome === 'not-in-data') {
      return { type: 'answerReceived', result: { outcome: 'not-in-data', summarised: readSummarised(body.summarised), ...readOf(body) } };
    }
    if (!Array.isArray(body.statements)) {
      return { type: 'questionFailed', message: FAILED_MESSAGE };
    }
    return {
      type: 'answerReceived',
      result: {
        outcome: 'answer',
        statements: body.statements,
        leftOut: body.leftOut === true,
        summarised: readSummarised(body.summarised),
        ...readOf(body),
      },
    };
  } catch (caught) {
    // A network failure rejects fetch; a body that is not JSON rejects json();
    // the timeout aborts either one with a TimeoutError.
    const timedOut = caught instanceof Error && caught.name === 'TimeoutError';
    return {
      type: 'questionFailed',
      message: timedOut ? TIMEOUT_MESSAGE : caught instanceof TypeError ? 'Could not reach the server' : FAILED_MESSAGE,
    };
  }
}

/**
 * What of the archive the answer was asked over, there only when it was not
 * all of it (ADR 0070).
 *
 * @param {{ read?: unknown }} body
 * @returns {{ read?: import('@/lib/ai/context/parts.js').Read }}
 */
function readOf(body) {
  const read = readRead(body.read);
  return read === null ? {} : { read };
}

/**
 * @param {unknown} value
 * @param {string} fallback
 * @returns {string}
 */
function stringOr(value, fallback) {
  return typeof value === 'string' && value !== '' ? value : fallback;
}

/**
 * Sends a recorded voice note to the voice route (ADR 0093). Its clientId
 * is made once per recording, so sending it again after a lost answer files
 * it once. Never throws:
 *
 * - `voiceFiled`: kept, transcribed and filed; the words are the receipt's;
 * - `voiceKept`: the server has it and will file it later -- not lost;
 * - `voiceUnsent`: the server never kept it -- a network failure, a 5xx --
 *   so the page still holds the only copy and offers to send it again;
 * - `requestFailed`: the server refused it (a 4xx); sending it again would
 *   fail the same way.
 *
 * @param {Blob} audio
 * @param {string} clientId
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<import('./captureBarReducer.js').CaptureBarAction>}
 */
export async function submitVoice(audio, clientId, fetchImpl = fetch) {
  const form = new FormData();
  form.set('audio', audio, 'voice-note');
  form.set('clientId', clientId);
  try {
    const response = await fetchImpl('/api/voice', { method: 'POST', body: form });
    const body = await response.json().catch(() => ({}));
    if (response.status >= 500) return { type: 'voiceUnsent', error: VOICE_UNSENT };
    if (!response.ok) return { type: 'requestFailed', error: body.error ?? 'The voice note was refused' };
    if (body.outcome === 'filed') return { type: 'voiceFiled', text: String(body.text ?? ''), receipt: body.receipt };
    return { type: 'voiceKept', error: voiceKeptMessage(body.reason) };
  } catch {
    return { type: 'voiceUnsent', error: VOICE_UNSENT };
  }
}

/** The voice note is only in this page. */
export const VOICE_UNSENT = 'The voice note was not saved. Send it again before you close this page.';

/**
 * What the bar says when the server kept a note and filed nothing from it.
 *
 * @param {unknown} reason
 * @returns {string}
 */
export function voiceKeptMessage(reason) {
  if (reason === 'empty') return 'Voice note saved, but nothing was heard in it.';
  if (reason === 'not-configured') return 'Voice note saved. It will be filed once transcription is set up.';
  return 'Voice note saved, but it could not be transcribed. It will be filed on the next try.';
}

/**
 * Has a question asked aloud read into words (ADR 0095). Nothing is kept
 * and nothing asked: the bar asks the words. Never throws.
 *
 * @param {Blob} audio
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<import('./captureBarReducer.js').CaptureBarAction>}
 *   `questionHeard`, or `questionFailed` with why
 */
export async function submitSpokenQuestion(audio, fetchImpl = fetch) {
  const form = new FormData();
  form.set('audio', audio, 'question');
  try {
    const response = await fetchImpl('/api/voice/question', { method: 'POST', body: form });
    const body = await response.json().catch(() => ({}));
    if (response.ok && typeof body.text === 'string' && body.text.trim() !== '') {
      const problem = questionProblem(body.text.trim());
      if (problem !== null) return { type: 'questionFailed', message: problem, retryable: false };
      return { type: 'questionHeard', question: body.text };
    }
    if (body.reason === 'empty') return { type: 'questionFailed', message: 'Nothing was heard. Ask again.', retryable: false };
    if (body.reason === 'not-configured') return { type: 'questionFailed', message: 'Transcription is not set up, so a question cannot be asked aloud.', retryable: false };
    return { type: 'questionFailed', message: 'The question could not be heard. Ask again or type it.', retryable: false };
  } catch {
    return { type: 'questionFailed', message: 'Could not reach the server', retryable: false };
  }
}
