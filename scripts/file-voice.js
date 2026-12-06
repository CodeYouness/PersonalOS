#!/usr/bin/env node
/**
 * `npm run voice:file`: transcribes and files every voice note kept but not
 * filed yet (ADR 0093) -- notes recorded before WHISPER_MODEL was set, or
 * whose transcription failed. Each note is filed once, however often this
 * runs. It writes through the store: stop `npm run serve` first, or run it
 * while serve is down, as with every other writing script.
 */

import { fileWaitingVoiceNotes } from '../lib/voice/notes.js';

const results = await fileWaitingVoiceNotes();
if (results.length === 0) {
  console.log('No voice note is waiting.');
} else {
  for (const result of results) {
    console.log(
      result.outcome === 'filed'
        ? 'filed ' + result.noteId + ' as ' + result.receipt.destination + ': ' + result.text
        : 'kept ' + result.noteId + ' (' + result.reason + '): ' + result.error
    );
  }
  const filed = results.filter((result) => result.outcome === 'filed').length;
  console.log(filed + ' of ' + results.length + ' filed.');
}
