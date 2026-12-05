import { NextResponse } from 'next/server';

import { saveInsight } from '@/lib/store.js';

export const dynamic = 'force-dynamic';

/**
 * Keep or discard one item of the weekly reading (ADR 0091): `{ week, kind,
 * text, cites, status }`. A kept item is the one text a model wrote that is
 * kept, and only because you kept it; a discarded one is kept only so it is
 * not said again. The store checks every field; 400 with its words.
 *
 * @param {Request} request
 */
export async function POST(request) {
  const body = await request.json().catch(() => null);
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ status: 'error', message: 'expected a JSON object' }, { status: 400 });
  }

  try {
    const insight = await saveInsight(body);
    return NextResponse.json({ ok: true, insight });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[insights] could not save an item of the reading:', message);
    return NextResponse.json({ status: 'error', message }, { status: 400 });
  }
}
