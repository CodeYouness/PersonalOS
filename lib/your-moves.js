/**
 * Your move (ADR 0096), read for a page: the run log and the waiting voice
 * notes from the store, which settings are present from the environment,
 * and the folder the server runs from. Reads saved values only (rule 3):
 * nothing is run and no program is asked whether it is installed.
 *
 * Plain Node, relative imports only.
 */

import { env } from './config/env.js';
import { yourMoves } from './domain/derive/your-moves.js';
import { getRuns, getVoiceNotes } from './store.js';

/**
 * @returns {Promise<import('./domain/derive/your-moves.js').YourMove[]>}
 */
export async function readYourMoves() {
  const [runs, notes] = await Promise.all([getRuns(), getVoiceNotes()]);
  return yourMoves({
    runs,
    settings: {
      calendar: env.calendarIcalUrls.length > 0,
      backup: env.backupDir !== null,
      telegram: env.telegramBotToken !== null && env.telegramChatId !== null,
      voice: env.voice.whisperModel !== null,
      model: env.anthropicApiKey !== null,
    },
    waitingVoiceNotes: notes.filter((note) => note.filedAt === null).length,
    repository: process.cwd(),
  });
}
