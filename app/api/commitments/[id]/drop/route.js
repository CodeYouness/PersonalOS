import { NextResponse } from 'next/server';

import { dropCommitment, getCommitment } from '@/lib/store.js';

export const dynamic = 'force-dynamic';

/**
 * Drop an if-then commitment that no longer holds (ADR 0090): it stays
 * listed on its goal and never comes back on Home. Once. 404 for an unknown
 * one, 400 when the store refuses.
 *
 * @param {Request} _request
 * @param {{ params: Promise<{ id: string }> }} context
 */
export async function POST(_request, { params }) {
  const { id } = await params;
  if ((await getCommitment(id)) === null) {
    return NextResponse.json({ status: 'error', message: 'no commitment with id ' + id }, { status: 404 });
  }

  try {
    const commitment = await dropCommitment(id);
    return NextResponse.json({ ok: true, commitment });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[commitments] could not drop commitment ' + id + ':', message);
    return NextResponse.json({ status: 'error', message }, { status: 400 });
  }
}
