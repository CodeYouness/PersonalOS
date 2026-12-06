/**
 * Speech out (ADR 0095): an answer read aloud by the browser's own speech
 * synthesis, with a voice that runs on the machine -- `localService` -- so
 * the words of an answer, which carry your data, are not sent anywhere to be
 * spoken. No local voice, no reading: the button is not shown.
 *
 * `spokenText` is pure and tested; the rest touches `window.speechSynthesis`.
 */

import { TOO_LARGE_TEXT } from './answerNotes.js';

/**
 * What is read aloud for an answer: its statements, one after the other,
 * or what the panel says in their place. Citations are not read: they are
 * there to be looked at.
 *
 * @param {import('./captureBarReducer.js').AnswerState} answer
 * @returns {string}
 */
export function spokenText(answer) {
  switch (answer.outcome) {
    case 'answer':
      return (answer.statements ?? []).map((statement) => statement.text.trim()).filter((text) => text !== '').join(' ');
    case 'not-in-data':
      return 'Not in your data.';
    case 'no-model':
      return 'No model configured.';
    case 'too-large':
      return TOO_LARGE_TEXT;
    default:
      return answer.message ?? "The model didn't answer.";
  }
}

/**
 * A voice for this language that runs on the machine, the language's
 * default first; null when there is none.
 *
 * @param {SpeechSynthesisVoice[]} voices
 * @param {string} language a BCP 47 tag, `it-IT`
 * @returns {SpeechSynthesisVoice | null}
 */
export function localVoiceFor(voices, language) {
  const local = voices.filter((voice) => voice.localService);
  const base = language.toLowerCase().split('-')[0];
  const fits = local.filter((voice) => voice.lang.toLowerCase().replace('_', '-').split('-')[0] === base);
  return fits.find((voice) => voice.default) ?? fits.find((voice) => voice.lang.toLowerCase().replace('_', '-') === language.toLowerCase()) ?? fits[0] ?? null;
}

/** @returns {SpeechSynthesis | null} */
function synthesis() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
}

/**
 * The language an answer is read in: the page's own reader's.
 *
 * @returns {string}
 */
function readerLanguage() {
  return typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en-US';
}

/** @returns {boolean} whether a local voice can read in the reader's language */
export function canSpeak() {
  const speech = synthesis();
  return speech !== null && localVoiceFor(speech.getVoices(), readerLanguage()) !== null;
}

/**
 * Reads a text aloud, stopping whatever was being read. Resolves when it
 * ends, is stopped or cannot start; never rejects.
 *
 * @param {string} text
 * @returns {Promise<void>}
 */
export function speak(text) {
  const speech = synthesis();
  const voice = speech === null ? null : localVoiceFor(speech.getVoices(), readerLanguage());
  if (speech === null || voice === null || text.trim() === '') return Promise.resolve();
  speech.cancel();
  return new Promise((resolve) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.onend = () => resolve();
    utterance.onerror = () => resolve();
    speech.speak(utterance);
  });
}

/** Stops reading. */
export function stopSpeaking() {
  synthesis()?.cancel();
}

/**
 * Calls back once the browser's voices are known: some load them after the
 * page. Returns the way to stop listening.
 *
 * @param {() => void} callback
 * @returns {() => void}
 */
export function onVoicesKnown(callback) {
  const speech = synthesis();
  if (speech === null) return () => {};
  callback();
  speech.addEventListener('voiceschanged', callback);
  return () => speech.removeEventListener('voiceschanged', callback);
}
