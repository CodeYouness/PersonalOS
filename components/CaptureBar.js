'use client';

import { useEffect, useReducer, useRef, useState } from 'react';

import AnswerPanel from '@/components/AnswerPanel.js';
import { applyAskGesture, captureBarReducer, INITIAL_STATE } from '@/components/captureBarReducer.js';
import { questionProblem, submitCapture, submitQuestion, submitSpokenQuestion, submitVoice } from '@/components/captureBarSubmit.js';
import { formatReceiptWhat } from '@/lib/domain/format.js';
import { limits } from '@/personalos.config.js';

/** How long a receipt or error sits before returning to idle on its own. */
const AUTO_DISMISS_MS = 4000;

/** What the recorder is asked for, first that the browser can make: all are VOICE_AUDIO_TYPES. */
const RECORDING_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

/**
 * @param {boolean} listening
 * @param {boolean} asking
 */
function micLabel(listening, asking) {
  if (asking) return listening ? 'Stop and ask the question' : 'Ask a question aloud';
  return listening ? 'Stop and file the voice note' : 'Record a voice note';
}

/** @returns {string | undefined} */
function recordingType() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return undefined;
  return RECORDING_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
}

/**
 * The persistent capture bar, ported from design/mockup.html's
 * `#capture-bar`, the mockup's `data-state` toggling reused as-is. The
 * microphone records a voice note -- press to start, press again to stop --
 * that the server keeps, transcribes and files (ADR 0093).
 *
 * Mounted once in app/layout.js, not per screen, since the mockup places it
 * as a fixed element outside every `screen-*` section. That is also why the
 * answer panel survives moving between screens: it is this component's
 * state, and this component is never unmounted.
 *
 * Capture or question is decided by the Ask toggle alone -- never by what
 * the sentence says -- and each goes to its own route, never both (#172).
 */
export default function CaptureBar() {
  const [state, dispatch] = useReducer(captureBarReducer, INITIAL_STATE);
  const [draft, setDraft] = useState('');
  const inputRef = useRef(/** @type {HTMLInputElement | null} */ (null));
  const wasAsking = useRef(false);
  /** @type {import('react').MutableRefObject<MediaRecorder | null>} */
  const recorder = useRef(null);
  /** The recording not yet received by the server, kept to send again. */
  const unsentNote = useRef(/** @type {{ audio: Blob, clientId: string } | null} */ (null));

  // Only dismisses the receipt/error banner. It must never touch `draft`:
  // the user may already be typing their next capture by the time this
  // fires, and wiping the input out from under them would be exactly the
  // silent data loss rule 2 exists to prevent.
  useEffect(() => {
    if (state.status !== 'done' && state.status !== 'error') return undefined;
    const timer = setTimeout(() => dispatch({ type: 'dismiss' }), AUTO_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [state.status]);

  // The input is disabled while a question is in flight, which drops focus to
  // the page. When the answer lands, hand it back -- unless the user has
  // already moved on to something else of their own.
  useEffect(() => {
    const asking = state.status === 'asking';
    const settled = wasAsking.current && !asking;
    wasAsking.current = asking;
    if (!settled) return;
    const active = document.activeElement;
    if (active === null || active === document.body || active === inputRef.current) inputRef.current?.focus();
  }, [state.status]);

  /** @param {import('react').FormEvent<HTMLFormElement>} event */
  async function handleSubmit(event) {
    event.preventDefault();
    const text = draft.trim();
    if (text === '' || state.status === 'processing' || state.status === 'asking') return;

    if (state.mode === 'ask') {
      // Too long to send: say so and keep the draft, in Ask mode, to shorten.
      const problem = questionProblem(text);
      if (problem !== null) {
        dispatch({ type: 'requestFailed', error: problem });
        return;
      }
      dispatch({ type: 'submitQuestion', question: text });
      // The question is the panel's now (a retry resends it from there), so
      // the draft goes the moment it is sent. The input is disabled while
      // asking, so nothing typed can be lost by clearing it.
      setDraft('');
      dispatch(await submitQuestion(text));
      return;
    }

    dispatch({ type: 'submit', text });
    const action = await submitCapture(text);
    dispatch(action);
    // Cleared only on success, and only here -- on failure the text stays
    // so the user can fix and resend it, not retype it from memory.
    if (action.type === 'receiptReceived') setDraft('');
  }

  /** The same question again, from the panel -- never from whatever is in the draft. */
  async function handleRetry() {
    const question = state.answer?.question;
    if (state.answer?.outcome !== 'failed' || state.answer.retryable === false || question === undefined) return;
    if (state.status === 'processing' || state.status === 'asking') return;

    dispatch({ type: 'retryQuestion' });
    dispatch(await submitQuestion(question));
  }

  /** Sends a recording, and keeps it while the server has not got it. */
  async function sendVoice(/** @type {{ audio: Blob, clientId: string }} */ note) {
    unsentNote.current = note;
    const action = await submitVoice(note.audio, note.clientId);
    if (action.type !== 'voiceUnsent') unsentNote.current = null;
    dispatch(action);
  }

  async function startListening() {
    if (state.status === 'listening' || state.status === 'processing' || state.status === 'asking') return;
    if (state.unsent) return;
    // Decided when the recording starts: a question in Ask mode, else a note.
    const asking = state.mode === 'ask';
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      dispatch({ type: 'requestFailed', error: 'This browser cannot record from the microphone.' });
      return;
    }
    /** @type {MediaStream} */
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      dispatch({ type: 'requestFailed', error: 'The microphone is not allowed for this page.' });
      return;
    }
    const type = recordingType();
    const rec = new MediaRecorder(stream, type === undefined ? undefined : { mimeType: type });
    /** @type {Blob[]} */
    const chunks = [];
    const limit = setTimeout(() => {
      if (rec.state === 'recording') rec.stop();
    }, limits.voiceMaxSeconds * 1000);
    rec.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    rec.onstop = () => {
      clearTimeout(limit);
      for (const track of stream.getTracks()) track.stop();
      recorder.current = null;
      dispatch({ type: 'stopListening' });
      const audio = new Blob(chunks, { type: rec.mimeType || type || 'audio/webm' });
      if (audio.size === 0) {
        dispatch({ type: 'requestFailed', error: 'Nothing was recorded.' });
        return;
      }
      if (asking) void askAloud(audio);
      else void sendVoice({ audio, clientId: globalThis.crypto.randomUUID() });
    };
    recorder.current = rec;
    rec.start();
    dispatch({ type: 'startListening' });
  }

  /** A question asked aloud: heard, then asked as if typed (ADR 0095). */
  async function askAloud(/** @type {Blob} */ audio) {
    const heard = await submitSpokenQuestion(audio);
    dispatch(heard);
    if (heard.type === 'questionHeard') dispatch(await submitQuestion(heard.question.trim()));
  }

  function handleMic() {
    if (recorder.current !== null && recorder.current.state === 'recording') {
      recorder.current.stop();
      return;
    }
    void startListening();
  }

  async function handleResendVoice() {
    const note = unsentNote.current;
    if (note === null || !state.unsent) return;
    dispatch({ type: 'retryVoice' });
    await sendVoice(note);
  }

  function handleDropVoice() {
    unsentNote.current = null;
    dispatch({ type: 'dropVoice' });
  }

  /** @param {import('react').ChangeEvent<HTMLInputElement>} event */
  function handleChange(event) {
    // A leading "?" turns Ask on and is not part of the question.
    const next = applyAskGesture(state.mode, event.target.value);
    if (next.mode !== state.mode) dispatch({ type: 'enableAsk' });
    setDraft(next.draft);
  }

  return (
    <div id="capture-bar" data-state={state.status} data-unsent={state.unsent ? 'true' : undefined} data-mode={state.mode} data-answer={state.answer ? 'open' : 'closed'}>
      {/* A live region that is always there, so an answer, "Not in your data"
          or a failure arriving inside it is announced. */}
      <div aria-live="polite">
        {state.answer && (
          <AnswerPanel
            answer={state.answer}
            onClose={() => {
              dispatch({ type: 'closeAnswer' });
              // The close button goes with the panel: focus goes back to the bar.
              inputRef.current?.focus();
            }}
            onRetry={handleRetry}
          />
        )}
      </div>

      <div className="receipt">
        {state.status === 'done' && state.receipt && (
          <div className="receipt-line">
            <span className="badge badge-ok">{state.receipt.destination}</span>
            <span className={'badge badge-route-' + state.receipt.route}>{state.receipt.route}</span>
            <span className="receipt-what">
              {formatReceiptWhat(state.text, state.receipt.note, state.receipt.route)}
            </span>
          </div>
        )}
        {state.status === 'error' && <p className="receipt-error">{state.error}</p>}
        {state.unsent && (
          <div className="receipt-actions">
            <button type="button" className="btn-ghost" onClick={handleResendVoice}>
              Send again
            </button>
            <button type="button" className="btn-ghost" onClick={handleDropVoice}>
              Discard
            </button>
          </div>
        )}
      </div>

      <form className="capture-shell" onSubmit={handleSubmit}>
        {/* Always there, like Ask. In Ask mode it records a question, whose
            answer is read aloud; otherwise a voice note to file. */}
        <button
          type="button"
          className="mic"
          aria-label={micLabel(state.status === 'listening', state.mode === 'ask')}
          aria-pressed={state.status === 'listening'}
          disabled={state.unsent || state.status === 'processing' || state.status === 'asking'}
          onClick={handleMic}
        >
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <rect x="5.5" y="1.5" width="5" height="8" rx="2.5" stroke="currentColor" strokeWidth="1.4" />
            <path d="M3 7.5a5 5 0 0 0 10 0M8 12.5V14.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </button>
        {/* Always present, with or without a model: a control does not come
            and go with a setting. No model is said by the answer. */}
        <button
          type="button"
          className="btn-ghost ask-toggle"
          aria-pressed={state.mode === 'ask'}
          disabled={state.status === 'asking' || state.status === 'listening'}
          onClick={() => dispatch({ type: 'toggleAsk' })}
        >
          Ask
        </button>
        <input
          ref={inputRef}
          className="capture-input"
          placeholder="Say it once — or ask a question"
          value={draft}
          disabled={state.status === 'processing' || state.status === 'asking' || state.status === 'listening'}
          onChange={handleChange}
        />
        <div className="capture-status status-listening">
          <i className="pulse" />
          Listening
        </div>
        <div className="capture-status status-processing">
          <i className="spinner" />
          {state.mode === 'ask' ? 'Hearing' : 'Filing'}
        </div>
        <div className="capture-status status-asking">
          <i className="spinner" />
          Asking
        </div>
        <div className="capture-status status-done">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
            <path
              d="M2 6.3l2.7 2.7L10 3.5"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          Filed
        </div>
      </form>
    </div>
  );
}
