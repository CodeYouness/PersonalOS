import { describe, expect, it } from 'vitest';

import { applyAskGesture, captureBarReducer, INITIAL_STATE } from '@/components/captureBarReducer.js';

describe('captureBarReducer', () => {
  it('starts idle', () => {
    expect(INITIAL_STATE).toEqual({ status: 'idle', text: '', receipt: null, error: null, mode: 'capture', answer: null, unsent: false, spoken: false });
  });

  it('moves to processing on submit, keeping the text', () => {
    const state = captureBarReducer(INITIAL_STATE, { type: 'submit', text: 'Call the accountant' });

    expect(state).toEqual({ status: 'processing', text: 'Call the accountant', receipt: null, error: null, mode: 'capture', answer: null, unsent: false, spoken: false });
  });

  it('ignores a second submit while already processing', () => {
    const processing = captureBarReducer(INITIAL_STATE, { type: 'submit', text: 'First' });
    const state = captureBarReducer(processing, { type: 'submit', text: 'Second' });

    expect(state).toBe(processing);
  });

  it('moves to done with the receipt when the request succeeds', () => {
    const processing = captureBarReducer(INITIAL_STATE, { type: 'submit', text: 'Call the accountant' });
    const state = captureBarReducer(processing, {
      type: 'receiptReceived',
      receipt: { destination: 'task', route: 'rules' },
    });

    expect(state).toEqual({
      status: 'done',
      text: 'Call the accountant',
      receipt: { destination: 'task', route: 'rules' },
      error: null,
      mode: 'capture',
      answer: null,
      unsent: false,
      spoken: false,
    });
  });

  it('moves to error, keeping the text so nothing typed is lost', () => {
    const processing = captureBarReducer(INITIAL_STATE, { type: 'submit', text: 'Call the accountant' });
    const state = captureBarReducer(processing, { type: 'requestFailed', error: 'Could not reach the server' });

    expect(state).toEqual({
      status: 'error',
      text: 'Call the accountant',
      receipt: null,
      error: 'Could not reach the server',
      mode: 'capture',
      answer: null,
      unsent: false,
      spoken: false,
    });
  });

  it('returns to idle from done on dismiss', () => {
    const done = captureBarReducer(INITIAL_STATE, {
      type: 'receiptReceived',
      receipt: { destination: 'task', route: 'rules' },
    });

    expect(captureBarReducer(done, { type: 'dismiss' })).toEqual(INITIAL_STATE);
  });

  it('returns to idle from error on dismiss', () => {
    const error = captureBarReducer(INITIAL_STATE, { type: 'requestFailed', error: 'oops' });

    expect(captureBarReducer(error, { type: 'dismiss' })).toEqual(INITIAL_STATE);
  });

  it('leaves an open answer alone when a receipt is dismissed', () => {
    const answered = captureBarReducer(askingState('How much did I spend?'), {
      type: 'answerReceived',
      result: { outcome: 'not-in-data' },
    });
    const done = captureBarReducer(answered, {
      type: 'receiptReceived',
      receipt: { destination: 'task', route: 'rules' },
    });

    expect(captureBarReducer(done, { type: 'dismiss' }).answer).toEqual(answered.answer);
  });

  it('does not dismiss while a question is in flight', () => {
    const asking = askingState('How much did I spend?');

    expect(captureBarReducer(asking, { type: 'dismiss' })).toBe(asking);
  });
});

/** @param {string} question */
function askingState(question) {
  const asking = captureBarReducer(INITIAL_STATE, { type: 'toggleAsk' });
  return captureBarReducer(asking, { type: 'submitQuestion', question });
}

describe('captureBarReducer, Ask mode', () => {
  it('turns Ask on and off with the toggle', () => {
    const on = captureBarReducer(INITIAL_STATE, { type: 'toggleAsk' });
    expect(on.mode).toBe('ask');

    expect(captureBarReducer(on, { type: 'toggleAsk' }).mode).toBe('capture');
  });

  it('ignores the toggle while a question is in flight', () => {
    const asking = askingState('What is on my plate?');

    expect(captureBarReducer(asking, { type: 'toggleAsk' })).toBe(asking);
  });

  it('turns Ask on from the leading-? gesture', () => {
    const on = captureBarReducer(INITIAL_STATE, { type: 'enableAsk' });

    expect(on.mode).toBe('ask');
    expect(captureBarReducer(on, { type: 'enableAsk' })).toBe(on);
  });

  it('moves to asking on submitQuestion, remembering the trimmed question', () => {
    const on = captureBarReducer(INITIAL_STATE, { type: 'toggleAsk' });
    const state = captureBarReducer(on, { type: 'submitQuestion', question: '  What is on my plate?  ' });

    expect(state).toEqual({
      status: 'asking',
      text: 'What is on my plate?',
      receipt: null,
      error: null,
      mode: 'ask',
      answer: null,
      unsent: false,
      spoken: false,
    });
  });

  it('refuses an empty or whitespace-only question without changing state', () => {
    const on = captureBarReducer(INITIAL_STATE, { type: 'toggleAsk' });

    expect(captureBarReducer(on, { type: 'submitQuestion', question: '' })).toBe(on);
    expect(captureBarReducer(on, { type: 'submitQuestion', question: '   \n ' })).toBe(on);
  });

  it('ignores a second question while one is in flight', () => {
    const asking = askingState('First?');

    expect(captureBarReducer(asking, { type: 'submitQuestion', question: 'Second?' })).toBe(asking);
  });

  it('ignores a capture submit while a question is in flight', () => {
    const asking = askingState('First?');

    expect(captureBarReducer(asking, { type: 'submit', text: 'Call the accountant' })).toBe(asking);
  });

  it('refuses a question while a capture is being filed', () => {
    const processing = captureBarReducer(INITIAL_STATE, { type: 'submit', text: 'Call the accountant' });
    const state = captureBarReducer(processing, { type: 'submitQuestion', question: 'What?' });

    expect(state).toBe(processing);
  });

  it('stores an answer, goes idle and returns to capture', () => {
    const result = {
      outcome: 'answer',
      statements: [{ text: 'One task is open.', citations: [{ id: 'task_seed_1', type: 'task', label: 'Send the revised quote' }] }],
      leftOut: false,
    };
    const state = captureBarReducer(askingState('What is open?'), { type: 'answerReceived', result });

    expect(state.status).toBe('idle');
    expect(state.mode).toBe('capture');
    expect(state.answer).toEqual({ question: 'What is open?', ...result });
  });

  it('stores the too-large outcome, returns to capture, and offers no retry', () => {
    const state = captureBarReducer(askingState('What did I spend?'), {
      type: 'answerReceived',
      result: { outcome: 'too-large' },
    });

    expect(state.answer).toEqual({ question: 'What did I spend?', outcome: 'too-large' });
    expect(state.mode).toBe('capture');
    expect(state.status).toBe('idle');
    // Asking again changes nothing, so the reducer does not let it.
    expect(captureBarReducer(state, { type: 'retryQuestion' })).toBe(state);
  });

  it('keeps what was summarised on the answer it came with', () => {
    const state = captureBarReducer(askingState('What did I spend?'), {
      type: 'answerReceived',
      result: { outcome: 'not-in-data', summarised: { before: '2026-06' } },
    });

    expect(state.answer).toEqual({
      question: 'What did I spend?',
      outcome: 'not-in-data',
      summarised: { before: '2026-06' },
    });
  });

  it.each(['not-in-data', 'no-model'])('stores the %s outcome and returns to capture', (outcome) => {
    const state = captureBarReducer(askingState('What is open?'), { type: 'answerReceived', result: { outcome } });

    expect(state.answer).toEqual({ question: 'What is open?', outcome });
    expect(state.mode).toBe('capture');
    expect(state.status).toBe('idle');
  });

  it('stores a failure with its message, returns to capture, and keeps the question for a retry', () => {
    const state = captureBarReducer(askingState('What is open?'), {
      type: 'questionFailed',
      message: "The model didn't answer.",
    });

    expect(state.answer).toEqual({
      question: 'What is open?',
      outcome: 'failed',
      message: "The model didn't answer.",
    });
    expect(state.mode).toBe('capture');
    expect(state.status).toBe('idle');
  });

  it('remembers that a failure cannot be retried, so the panel does not offer it', () => {
    const state = captureBarReducer(askingState('What is open?'), {
      type: 'questionFailed',
      message: 'question must be at most 1000 characters',
      retryable: false,
    });

    expect(state.answer).toEqual({
      question: 'What is open?',
      outcome: 'failed',
      message: 'question must be at most 1000 characters',
      retryable: false,
    });
    // A retry of it is refused too.
    expect(captureBarReducer(state, { type: 'retryQuestion' })).toBe(state);
  });

  it('retries the same question without retyping it, and clears the failed answer', () => {
    const failed = captureBarReducer(askingState('What is open?'), { type: 'questionFailed', message: 'x' });
    const state = captureBarReducer(failed, { type: 'retryQuestion' });

    expect(state.status).toBe('asking');
    expect(state.text).toBe('What is open?');
    expect(state.mode).toBe('ask');
    expect(state.answer).toBeNull();
  });

  it('only retries a failed answer', () => {
    const answered = captureBarReducer(askingState('What is open?'), {
      type: 'answerReceived',
      result: { outcome: 'not-in-data' },
    });

    expect(captureBarReducer(answered, { type: 'retryQuestion' })).toBe(answered);
    expect(captureBarReducer(INITIAL_STATE, { type: 'retryQuestion' })).toBe(INITIAL_STATE);
  });

  it('closes the answer', () => {
    const answered = captureBarReducer(askingState('What is open?'), {
      type: 'answerReceived',
      result: { outcome: 'not-in-data' },
    });

    expect(captureBarReducer(answered, { type: 'closeAnswer' }).answer).toBeNull();
  });

  it('still shows an answer that arrives after the panel was closed during the wait', () => {
    const asking = askingState('What is open?');
    const closed = captureBarReducer(asking, { type: 'closeAnswer' });
    const state = captureBarReducer(closed, { type: 'answerReceived', result: { outcome: 'not-in-data' } });

    expect(closed.status).toBe('asking');
    expect(state.answer).toEqual({ question: 'What is open?', outcome: 'not-in-data' });
  });

  it('stays closed when the panel is closed after the answer arrived', () => {
    const answered = captureBarReducer(askingState('What is open?'), {
      type: 'answerReceived',
      result: { outcome: 'not-in-data' },
    });

    expect(captureBarReducer(captureBarReducer(answered, { type: 'closeAnswer' }), { type: 'closeAnswer' }).answer).toBeNull();
  });

  it('files a sentence typed with Ask off exactly as before', () => {
    const answered = captureBarReducer(askingState('What is open?'), {
      type: 'answerReceived',
      result: { outcome: 'not-in-data' },
    });
    const state = captureBarReducer(answered, { type: 'submit', text: 'What is open' });

    expect(state.status).toBe('processing');
    expect(state.mode).toBe('capture');
  });
});

describe('applyAskGesture', () => {
  it('turns Ask on and strips a leading ?', () => {
    expect(applyAskGesture('capture', '?')).toEqual({ mode: 'ask', draft: '' });
    expect(applyAskGesture('capture', '?What is open')).toEqual({ mode: 'ask', draft: 'What is open' });
  });

  it('keeps whitespace after the ? out of the question', () => {
    expect(applyAskGesture('capture', '?   What is open')).toEqual({ mode: 'ask', draft: 'What is open' });
  });

  it('treats a ? that is not first as plain text', () => {
    expect(applyAskGesture('capture', 'Is this a question?')).toEqual({ mode: 'capture', draft: 'Is this a question?' });
    expect(applyAskGesture('capture', ' ?x')).toEqual({ mode: 'capture', draft: ' ?x' });
  });

  it('leaves a leading ? alone when Ask is already on', () => {
    expect(applyAskGesture('ask', '?What is open')).toEqual({ mode: 'ask', draft: '?What is open' });
  });

  it('changes nothing for ordinary text', () => {
    expect(applyAskGesture('capture', 'Call the accountant')).toEqual({
      mode: 'capture',
      draft: 'Call the accountant',
    });
  });
});

describe('the microphone (ADR 0093)', () => {
  const receipt = { destination: 'task', route: 'rules' };

  it('listens, files, and shows the words it heard on the receipt', () => {
    let state = captureBarReducer(INITIAL_STATE, { type: 'startListening' });
    expect(state.status).toBe('listening');
    state = captureBarReducer(state, { type: 'stopListening' });
    expect(state.status).toBe('processing');
    state = captureBarReducer(state, { type: 'voiceFiled', text: 'chiamare Marta', receipt });
    expect(state).toMatchObject({ status: 'done', text: 'chiamare Marta', receipt });
  });

  it('does not listen while busy, and the mode cannot flip mid-recording', () => {
    const listeningNote = captureBarReducer(INITIAL_STATE, { type: 'startListening' });
    expect(captureBarReducer(listeningNote, { type: 'toggleAsk' })).toBe(listeningNote);
    const filing = captureBarReducer(INITIAL_STATE, { type: 'submit', text: 'x' });
    expect(captureBarReducer(filing, { type: 'startListening' })).toBe(filing);
    const listening = captureBarReducer(INITIAL_STATE, { type: 'startListening' });
    expect(captureBarReducer(listening, { type: 'submit', text: 'x' })).toBe(listening);
  });

  it('a note kept by the server is said and dismissed like any error', () => {
    const kept = captureBarReducer(INITIAL_STATE, { type: 'voiceKept', error: 'Voice note saved.' });
    expect(kept).toMatchObject({ status: 'error', unsent: false, spoken: false });
    expect(captureBarReducer(kept, { type: 'dismiss' }).status).toBe('idle');
  });

  it('a note the server never got stays until sent again or dropped', () => {
    const unsent = captureBarReducer(INITIAL_STATE, { type: 'voiceUnsent', error: 'not saved' });
    expect(unsent).toMatchObject({ status: 'error', unsent: true });
    expect(captureBarReducer(unsent, { type: 'dismiss' })).toBe(unsent);
    expect(captureBarReducer(unsent, { type: 'startListening' })).toBe(unsent);
    expect(captureBarReducer(unsent, { type: 'retryVoice' })).toMatchObject({ status: 'processing', unsent: true });
    expect(captureBarReducer(unsent, { type: 'dropVoice' })).toMatchObject({ status: 'idle', unsent: false, spoken: false });
    const sent = captureBarReducer(captureBarReducer(unsent, { type: 'retryVoice' }), { type: 'voiceFiled', text: 'x', receipt });
    expect(sent.unsent).toBe(false);
  });
});

describe('a question asked aloud (ADR 0095)', () => {
  it('listens in Ask mode, asks what was heard, and marks the answer to be read aloud', () => {
    let state = captureBarReducer(INITIAL_STATE, { type: 'toggleAsk' });
    state = captureBarReducer(state, { type: 'startListening' });
    expect(state).toMatchObject({ status: 'listening', mode: 'ask' });
    state = captureBarReducer(state, { type: 'stopListening' });
    state = captureBarReducer(state, { type: 'questionHeard', question: ' what did I spend this week ' });
    expect(state).toMatchObject({ status: 'asking', text: 'what did I spend this week', spoken: true });
    state = captureBarReducer(state, { type: 'answerReceived', result: { outcome: 'not-in-data' } });
    expect(state.answer).toMatchObject({ question: 'what did I spend this week', outcome: 'not-in-data', spoken: true });
    expect(state.spoken).toBe(false);
  });

  it('a typed question is not read aloud on its own', () => {
    let state = captureBarReducer(INITIAL_STATE, { type: 'submitQuestion', question: 'how am I sleeping' });
    state = captureBarReducer(state, { type: 'answerReceived', result: { outcome: 'not-in-data' } });
    expect(state.answer?.spoken).toBeUndefined();
  });

  it('a question not heard is a failed answer with no retry', () => {
    let state = captureBarReducer(captureBarReducer(INITIAL_STATE, { type: 'toggleAsk' }), { type: 'startListening' });
    state = captureBarReducer(state, { type: 'stopListening' });
    state = captureBarReducer(state, { type: 'questionFailed', message: 'Nothing was heard.', retryable: false });
    expect(state).toMatchObject({ status: 'idle', answer: { outcome: 'failed', retryable: false, question: '' } });
  });
});
