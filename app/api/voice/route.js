import { NextResponse } from 'next/server';

import { resolveClientId } from '@/lib/domain/client-id.js';
import { errorMessage } from '@/lib/domain/error-message.js';
import { resolveSaidAt } from '@/lib/domain/said-at.js';
import { refuseUnlessAllowed } from '@/lib/phone-gate.js';
import { fileVoiceNote, voiceMediaType } from '@/lib/voice/notes.js';
import { CAPTURE_ORIGINS, limits, VOICE_AUDIO_TYPES } from '@/personalos.config.js';

export const dynamic = 'force-dynamic';

/**
 * A voice note in (ADR 0093): the capture bar's microphone, or anything
 * that records. A form with the audio as `audio`, and the capture route's
 * own `origin`, `saidAt` and `clientId`. Every check passes before anything
 * is written; then the audio is kept, transcribed on this machine and filed
 * as a capture.
 *
 * Answers `filed` with the words and the capture's receipt, or `kept` when
 * the note is saved but nothing was filed from it yet -- no transcription
 * set up, a transcription that failed, nothing heard. Both are a 200: the
 * note is not lost. A 500 means it was not kept, and the surface still
 * holds the recording.
 *
 * @param {Request} request
 */
export async function POST(request) {
  const refused = refuseUnlessAllowed(request);
  if (refused) return refused;

  const length = Number(request.headers.get('content-length'));
  if (Number.isFinite(length) && length > limits.voiceMaxBytes + 64 * 1024) {
    return NextResponse.json({ error: 'the voice note is larger than ' + limits.voiceMaxBytes + ' bytes' }, { status: 413 });
  }

  const form = await request.formData().catch(() => null);
  const audio = form?.get('audio');
  if (!(audio instanceof Blob) || audio.size === 0) {
    return NextResponse.json({ error: 'audio is required' }, { status: 400 });
  }
  if (audio.size > limits.voiceMaxBytes) {
    return NextResponse.json({ error: 'the voice note is larger than ' + limits.voiceMaxBytes + ' bytes' }, { status: 413 });
  }
  const mediaType = voiceMediaType(audio.type);
  if (mediaType === null) {
    return NextResponse.json({ error: 'audio must be one of ' + Object.keys(VOICE_AUDIO_TYPES).join(', ') }, { status: 415 });
  }

  const origin = textField(form, 'origin') ?? 'bar';
  if (!CAPTURE_ORIGINS.includes(origin)) {
    return NextResponse.json({ error: 'origin must be one of ' + CAPTURE_ORIGINS.join(', ') }, { status: 400 });
  }
  const said = resolveSaidAt(textField(form, 'saidAt') ?? undefined);
  if (!said.ok) return NextResponse.json({ error: said.error }, { status: 400 });
  const client = resolveClientId(textField(form, 'clientId') ?? undefined);
  if (!client.ok) return NextResponse.json({ error: client.error }, { status: 400 });

  try {
    const bytes = new Uint8Array(await audio.arrayBuffer());
    return NextResponse.json(await fileVoiceNote({ audio: bytes, mediaType, origin, saidAt: said.saidAt, clientId: client.clientId }));
  } catch (error) {
    console.error('[voice] the note was not kept:', error);
    return NextResponse.json({ error: 'The voice note was not saved: ' + errorMessage(error) }, { status: 500 });
  }
}

/**
 * A form field as text, null when absent or empty.
 *
 * @param {FormData | null | undefined} form
 * @param {string} name
 * @returns {string | null}
 */
function textField(form, name) {
  const value = form?.get(name);
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}
