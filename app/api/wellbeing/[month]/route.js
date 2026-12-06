import { NextResponse } from 'next/server';

import { deleteWellbeingCheck, saveWellbeingCheck } from '@/lib/store.js';

export const dynamic = 'force-dynamic';

/**
 * Answer a month's wellbeing scale (ADR 0092): `{ answers }`, the five WHO-5
 * answers, 0 to 5. Answering again corrects the month. The store refuses
 * anything else; 400 with its words.
 *
 * @param {Request} request
 * @param {{ params: Promise<{ month: string }> }} context
 */
export async function PUT(request, { params }) {
  const { month } = await params;
  const body = await request.json().catch(() => null);
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ status: 'error', message: 'expected a JSON object' }, { status: 400 });
  }

  try {
    const check = await saveWellbeingCheck({ month, answers: body.answers });
    return NextResponse.json({ ok: true, check });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[wellbeing] could not save ' + month + ':', message);
    return NextResponse.json({ status: 'error', message }, { status: 400 });
  }
}

/**
 * Delete a month's answers. 404 when the month has none.
 *
 * @param {Request} _request
 * @param {{ params: Promise<{ month: string }> }} context
 */
export async function DELETE(_request, { params }) {
  const { month } = await params;
  if (!(await deleteWellbeingCheck(month))) {
    return NextResponse.json({ status: 'error', message: 'no wellbeing answers for ' + month }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
