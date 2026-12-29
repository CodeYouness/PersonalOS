import { NextResponse } from 'next/server';

import { errorMessage } from '@/lib/domain/error-message.js';
import { readAlmanacSessions } from '@/lib/integrations/almanac/sessions.js';
import { upsertReadingSessionsByOrigin } from '@/lib/store.js';
import { limits } from '@/personalos.config.js';

export const dynamic = 'force-dynamic';

/**
 * Imports Almanac's sessions file (ADR 0110): the CSV as the body. Answers
 * how many sessions were new, changed, already there or of no length. A file
 * that cannot be read whole is refused with a 400 and writes nothing.
 *
 * @param {Request} request
 */
export async function POST(request) {
  const tooLarge = () => NextResponse.json({ status: 'error', message: 'The file is too large to be a sessions file' }, { status: 413 });
  if (Number(request.headers.get('content-length')) > limits.readingFileMaxLength) return tooLarge();
  const text = await request.text();
  if (text.length > limits.readingFileMaxLength) return tooLarge();

  try {
    const { sessions, skipped } = readAlmanacSessions(text, new Date().toISOString());
    return NextResponse.json({ ok: true, ...(await upsertReadingSessionsByOrigin(sessions)), skipped });
  } catch (error) {
    const message = errorMessage(error);
    console.error('[reading] the file was not imported:', message);
    return NextResponse.json({ status: 'error', message }, { status: 400 });
  }
}
