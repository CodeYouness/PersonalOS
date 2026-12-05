import { NextResponse } from 'next/server';

import { deleteCommitment, getCommitment, updateCommitment } from '@/lib/store.js';

export const dynamic = 'force-dynamic';

/**
 * Correct an if-then commitment's "if" or "then" (ADR 0090). The store
 * refuses a dropped one.
 *
 * @param {Request} request
 * @param {{ params: Promise<{ id: string }> }} context
 */
export async function PATCH(request, { params }) {
  const { id } = await params;
  const body = await request.json().catch(() => null);

  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ status: 'error', message: 'expected a JSON object' }, { status: 400 });
  }
  if (Object.keys(body).length === 0) {
    return NextResponse.json({ status: 'error', message: 'nothing to change' }, { status: 400 });
  }
  if ((await getCommitment(id)) === null) {
    return NextResponse.json({ status: 'error', message: 'no commitment with id ' + id }, { status: 404 });
  }

  try {
    return NextResponse.json({ ok: true, commitment: await updateCommitment(id, body) });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[commitments] could not update commitment ' + id + ':', message);
    return NextResponse.json({ status: 'error', message }, { status: 400 });
  }
}

/**
 * Delete an if-then commitment, after the panel has asked, with its link.
 *
 * @param {Request} _request
 * @param {{ params: Promise<{ id: string }> }} context
 */
export async function DELETE(_request, { params }) {
  const { id } = await params;
  if ((await getCommitment(id)) === null) {
    return NextResponse.json({ status: 'error', message: 'no commitment with id ' + id }, { status: 404 });
  }

  try {
    await deleteCommitment(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[commitments] could not delete commitment ' + id + ':', message);
    return NextResponse.json({ status: 'error', message }, { status: 400 });
  }
}
