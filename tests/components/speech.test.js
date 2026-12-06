/**
 * Speech out (ADR 0095): what an answer reads as, and which voice reads it
 * -- only one that runs on the machine.
 */

import { describe, expect, it } from 'vitest';

import { localVoiceFor, spokenText } from '@/components/speech.js';

/** @param {string} lang @param {boolean} localService @param {boolean} [isDefault] */
const voice = (lang, localService, isDefault = false) => /** @type {SpeechSynthesisVoice} */ ({ lang, localService, default: isDefault, name: lang, voiceURI: lang });

describe('spokenText', () => {
  it('reads the statements one after the other, without their citations', () => {
    const answer = /** @type {any} */ ({
      question: 'q',
      outcome: 'answer',
      statements: [
        { text: 'You spent 120 euro this week.', citations: [{ id: 'figure:spending', type: 'figure', label: 'Spending' }] },
        { text: ' Most of it on food. ', citations: [] },
      ],
    });
    expect(spokenText(answer)).toBe('You spent 120 euro this week. Most of it on food.');
  });

  it('reads what the panel says in place of an answer', () => {
    expect(spokenText({ question: 'q', outcome: 'not-in-data' })).toBe('Not in your data.');
    expect(spokenText({ question: 'q', outcome: 'failed', message: 'The model took too long to answer.' })).toBe('The model took too long to answer.');
  });
});

describe('localVoiceFor', () => {
  it('takes a voice on the machine in the reader\'s language, never one over the network', () => {
    const voices = [voice('it-IT', false, true), voice('en-US', true, true), voice('it-IT', true), voice('it_IT', true)];
    expect(localVoiceFor(voices, 'it-IT')).toBe(voices[2]);
    expect(localVoiceFor(voices, 'en-GB')).toBe(voices[1]);
    expect(localVoiceFor([voice('it-IT', false)], 'it-IT')).toBeNull();
    expect(localVoiceFor([voice('fr-FR', true)], 'it-IT')).toBeNull();
  });
});
