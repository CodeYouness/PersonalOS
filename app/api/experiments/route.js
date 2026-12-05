import { NextResponse } from 'next/server';

import { declareExperiment } from '@/lib/store.js';

export const dynamic = 'force-dynamic';

/**
 * Declare an experiment (ADR 0089) from the Review screen: a change, what it
 * watches, its first and last day. The store refuses a first day already
 * gone, a stretch too short or too long, and days another experiment holds;
 * 400 with its words.
 *
 * @param {Request} request
 */
export async function POST(request) {
  const body = await request.json().catch(() => null);
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ status: 'error', message: 'expected a JSON object' }, { status: 400 });
  }

  try {
    const experiment = await declareExperiment(body);
    return NextResponse.json({ ok: true, experiment });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[experiments] could not declare an experiment:', message);
    return NextResponse.json({ status: 'error', message }, { status: 400 });
  }
}
