/**
 * The capture bar's state machine, kept separate from the component that
 * renders it so the transitions are testable without a DOM.
 *
 * Status matches design/mockup.html's data-state values. `listening` is
 * the microphone recording (ADR 0093); stopping it files the voice note like
 * a sentence, `processing` until the server has kept and read it. `error` is not in the
 * mockup (an idealised comp has no failure states); it exists so a request
 * that never lands still tells the user something, per the rule that capture
 * must never look like it silently vanished. `asking` is the question twin
 * of `processing` (#172, ADR 0028).
 *
 *   idle --submit--> processing --receiptReceived--> done --dismiss--> idle
 *                        \--requestFailed--> error --dismiss--> idle
 *   idle --submitQuestion--> asking --answerReceived / questionFailed--> idle
 *   idle --startListening--> listening --stopListening--> processing
 *        --voiceFiled--> done | --voiceKept / requestFailed--> error
 *
 * A voice note that never reached the server is `unsent`: its error stays
 * until the user sends it again (`retryVoice`) or drops it (`dropVoice`),
 * since the recording lives only in the page until then.
 *
 * `mode` is the only thing that decides whether a sentence is filed or asked
 * -- never its content -- and every answer outcome sends it back to
 * `capture`, so the next sentence is a capture unless the user asks again.
 * `answer` is the panel above the bar; it is independent of `status`, so a
 * receipt coming and going never touches it.
 */

/**
 * @typedef {object} CitationChip
 * @property {string} id
 * @property {string} type
 * @property {string} label
 * @property {string[]} [labels] how the record stands: done, overdue, archived, expired, unconfirmed
 * @property {string | null} [opens] a site-relative address the context chose, or null
 *   (absent reads as null) when the record has no screen and expands in place
 * @property {string} [content] plain text shown when it expands; present only when `opens` is null
 *
 * @typedef {object} AnswerStatement
 * @property {string} text
 * @property {CitationChip[]} citations
 *
 * @typedef {object} Summarised transactions of the months before `before` were read as monthly totals (#175)
 * @property {string} [since] YYYY-MM, the oldest month summarised; there only when older months stayed whole
 * @property {string} before YYYY-MM, the first month listed in full after the summarised ones
 *
 * @typedef {object} AnswerResult what the questions route said, without the question
 * @property {'answer' | 'not-in-data' | 'no-model' | 'too-large'} outcome
 * @property {AnswerStatement[]} [statements]
 * @property {boolean} [leftOut]
 * @property {Summarised | null} [summarised]
 * @property {import('@/lib/ai/context/parts.js').Read} [read] what of the archive was read, when not all of it (ADR 0070)
 *
 * @typedef {object} AnswerState
 * @property {string} question
 * @property {'answer' | 'not-in-data' | 'no-model' | 'too-large' | 'failed'} outcome
 * @property {AnswerStatement[]} [statements]
 * @property {boolean} [leftOut]
 * @property {Summarised | null} [summarised]
 * @property {import('@/lib/ai/context/parts.js').Read} [read]
 * @property {string} [message] why a question failed
 * @property {boolean} [retryable] false when sending it again would fail the same way
 * @property {boolean} [spoken] asked aloud: the answer is read aloud as it arrives (ADR 0095)
 *
 * @typedef {object} CaptureBarState
 * @property {'idle' | 'listening' | 'processing' | 'asking' | 'done' | 'error'} status
 * @property {string} text the sentence being filed, or the question being asked
 * @property {{ destination: string, route: string, note?: string } | null} receipt
 * @property {string | null} error
 * @property {'capture' | 'ask'} mode
 * @property {AnswerState | null} answer
 * @property {boolean} unsent a voice note the server never received waits in the page
 * @property {boolean} spoken the question in flight was asked aloud
 *
 * @typedef {
 *   | { type: 'submit', text: string }
 *   | { type: 'receiptReceived', receipt: { destination: string, route: string, note?: string } }
 *   | { type: 'requestFailed', error: string }
 *   | { type: 'dismiss' }
 *   | { type: 'toggleAsk' }
 *   | { type: 'enableAsk' }
 *   | { type: 'submitQuestion', question: string }
 *   | { type: 'answerReceived', result: AnswerResult }
 *   | { type: 'questionFailed', message: string, retryable?: boolean }
 *   | { type: 'retryQuestion' }
 *   | { type: 'closeAnswer' }
 *   | { type: 'startListening' }
 *   | { type: 'stopListening' }
 *   | { type: 'voiceFiled', text: string, receipt: { destination: string, route: string, note?: string } }
 *   | { type: 'voiceKept', error: string }
 *   | { type: 'voiceUnsent', error: string }
 *   | { type: 'retryVoice' }
 *   | { type: 'dropVoice' }
 *   | { type: 'questionHeard', question: string }
 * } CaptureBarAction
 */

/** @type {CaptureBarState} */
export const INITIAL_STATE = {
  status: 'idle',
  text: '',
  receipt: null,
  error: null,
  mode: 'capture',
  answer: null,
  unsent: false,
  spoken: false,
};

/**
 * The leading-`?` gesture: with Ask off, a first character of `?` turns it
 * on and is not part of the question, nor is the whitespace after it. A `?`
 * anywhere else is plain text, and with Ask already on a leading `?` is the
 * user's own character, so it stays.
 *
 * @param {'capture' | 'ask'} mode
 * @param {string} draft
 * @returns {{ mode: 'capture' | 'ask', draft: string }}
 */
export function applyAskGesture(mode, draft) {
  if (mode === 'capture' && draft.startsWith('?')) {
    return { mode: 'ask', draft: draft.slice(1).trimStart() };
  }
  return { mode, draft };
}

/** A question or a capture is already on its way: nothing else may start. */
const BUSY = ['listening', 'processing', 'asking'];

/**
 * @param {CaptureBarState} state
 * @param {CaptureBarAction} action
 * @returns {CaptureBarState}
 */
export function captureBarReducer(state, action) {
  switch (action.type) {
    case 'submit':
      // Already filing or asking one -- the bar's own submit handler should
      // not call dispatch again mid-flight, but the reducer holds the
      // invariant too.
      if (BUSY.includes(state.status)) return state;
      return { ...state, status: 'processing', text: action.text, receipt: null, error: null };
    case 'receiptReceived':
      return { ...state, status: 'done', receipt: action.receipt, error: null };
    case 'requestFailed':
      return { ...state, status: 'error', receipt: null, error: action.error };
    case 'dismiss':
      // Only the receipt or error banner dismisses itself. A question in
      // flight is not a banner, and the answer panel is the user's to close.
      // A voice note not sent keeps its error on screen: it is still to be sent.
      if (state.status !== 'done' && state.status !== 'error') return state;
      if (state.unsent && state.status === 'error') return state;
      return { ...state, status: 'idle', text: '', receipt: null, error: null };
    case 'toggleAsk':
      // Mid-question the mode is not the user's to flip: the answer sends it
      // back to capture on its own. Nor while a recording is being made or
      // heard: what it is was decided when it started.
      if (BUSY.includes(state.status)) return state;
      return { ...state, mode: state.mode === 'ask' ? 'capture' : 'ask' };
    case 'enableAsk':
      if (state.status === 'asking' || state.mode === 'ask') return state;
      return { ...state, mode: 'ask' };
    case 'submitQuestion': {
      const question = action.question.trim();
      // The route 400s an empty question; the bar never sends one.
      if (question === '' || BUSY.includes(state.status)) return state;
      // The previous answer goes: it answered a different question, and the
      // panel comes back with this one's.
      return { ...state, status: 'asking', text: question, receipt: null, error: null, mode: 'ask', answer: null, spoken: false };
    }
    case 'questionHeard': {
      // A question asked aloud, heard: asked as if typed, and its answer read.
      const question = action.question.trim();
      if (question === '' || state.status !== 'processing' || state.mode !== 'ask') return state;
      return { ...state, status: 'asking', text: question, receipt: null, error: null, answer: null, spoken: true };
    }
    case 'answerReceived':
      // Shown even if the panel was closed or the user moved on while it
      // was in flight -- they asked for it. Closing after it arrives is
      // what `closeAnswer` is for.
      return {
        ...state,
        status: 'idle',
        receipt: null,
        error: null,
        mode: 'capture',
        spoken: false,
        answer: { question: state.text, ...action.result, ...(state.spoken ? { spoken: true } : {}) },
      };
    case 'questionFailed':
      return {
        ...state,
        status: 'idle',
        receipt: null,
        error: null,
        mode: 'capture',
        spoken: false,
        answer: {
          question: state.text,
          outcome: 'failed',
          message: action.message,
          ...(action.retryable === false ? { retryable: false } : {}),
          ...(state.spoken ? { spoken: true } : {}),
        },
      };
    case 'retryQuestion': {
      // The same question, from the panel, not from the draft.
      if (state.answer?.outcome !== 'failed' || state.answer.retryable === false || BUSY.includes(state.status)) {
        return state;
      }
      return { ...state, status: 'asking', text: state.answer.question, receipt: null, error: null, mode: 'ask', answer: null };
    }
    case 'closeAnswer':
      if (state.answer === null) return state;
      return { ...state, answer: null };
    case 'startListening':
      // In Ask mode the recording is a question (ADR 0095); otherwise a voice
      // note to file. One not sent is sent or dropped before another.
      if (BUSY.includes(state.status) || state.unsent) return state;
      return { ...state, status: 'listening', text: '', receipt: null, error: null };
    case 'stopListening':
      if (state.status !== 'listening') return state;
      return { ...state, status: 'processing' };
    case 'voiceFiled':
      return { ...state, status: 'done', text: action.text, receipt: action.receipt, error: null, unsent: false };
    case 'voiceKept':
      return { ...state, status: 'error', receipt: null, error: action.error, unsent: false };
    case 'voiceUnsent':
      return { ...state, status: 'error', receipt: null, error: action.error, unsent: true };
    case 'retryVoice':
      if (!state.unsent || BUSY.includes(state.status)) return state;
      return { ...state, status: 'processing', error: null };
    case 'dropVoice':
      if (!state.unsent || BUSY.includes(state.status)) return state;
      return { ...state, status: 'idle', text: '', error: null, unsent: false };
    default:
      return state;
  }
}
