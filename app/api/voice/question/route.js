import { NextResponse } from 'next/server';

import { errorMessage } from '@/lib/domain/error-message.js';
import { refuseUnlessAllowed } from '@/lib/phone-gate.js';
import { hearQuestion, voiceMediaType } from '@/lib/voice/notes.js';
import { limits, VOICE_AUDIO_TYPES } from '@/personalos.config.js';

export const dynamic = 'force-dynamic';

/**
 * A question asked aloud (ADR 0095): the audio, as a form's `audio`, read
 * into words on this machine and answered with them -- `{ text }` -- or with
 * why it could not be: `{ error, reason }`, `not-configured`, `failed` or
 * `empty`, with a 200 since nothing was lost. Nothing is kept, and nothing
 * is asked: the bar asks the questions route with the words, as if typed.
 *
 * @param {Request} request
 */
export async function POST(request) {
  const refused = refuseUnlessAllowed(request);
  if (refused) return refused;

  const form = await request.formData().catch(() => null);
  const audio = form?.get('audio');
  if (!(audio instanceof Blob) || audio.size === 0) {
    return NextResponse.json({ error: 'audio is required' }, { status: 400 });
  }
  if (audio.size > limits.voiceMaxBytes) {
    return NextResponse.json({ error: 'the question is larger than ' + limits.voiceMaxBytes + ' bytes' }, { status: 413 });
  }
  const mediaType = voiceMediaType(audio.type);
  if (mediaType === null) {
    return NextResponse.json({ error: 'audio must be one of ' + Object.keys(VOICE_AUDIO_TYPES).join(', ') }, { status: 415 });
  }

  try {
    const heard = await hearQuestion(new Uint8Array(await audio.arrayBuffer()), mediaType);
    if (!heard.ok) return NextResponse.json({ reason: heard.reason, error: heard.error });
    if (heard.text === '') return NextResponse.json({ reason: 'empty', error: 'Nothing was heard.' });
    return NextResponse.json({ text: heard.text });
  } catch (error) {
    return NextResponse.json({ error: 'The question was not heard: ' + errorMessage(error) }, { status: 500 });
  }
}
