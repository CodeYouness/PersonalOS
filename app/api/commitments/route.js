import { NextResponse } from 'next/server';

import { createCommitment } from '@/lib/store.js';

export const dynamic = 'force-dynamic';

/**
 * Make an if-then commitment on a goal (ADR 0090), from the Goals panel: its
 * "if", its "then" and the goal it protects. The store refuses a blank half,
 * an unknown goal and a done one; 400 with its words.
 *
 * @param {Request} request
 */
export async function POST(request) {
  const body = await request.json().catch(() => null);
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ status: 'error', message: 'expected a JSON object' }, { status: 400 });
  }

  try {
    const commitment = await createCommitment(body);
    return NextResponse.json({ ok: true, commitment });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[commitments] could not make a commitment:', message);
    return NextResponse.json({ status: 'error', message }, { status: 400 });
  }
}
