import { NextResponse } from 'next/server';

import { discardProposal } from '@/lib/actions/registry.js';
import { refuseUnlessAllowed } from '@/lib/phone-gate.js';

export const dynamic = 'force-dynamic';

/**
 * Discards a proposal (ADR 0080): nothing was written, so nothing is
 * undone; the line stays, discarded. Gated like Undo (../undo/route.js);
 * 404 for one that does not exist, 400 for one not waiting.
 *
 * @param {Request} request
 * @param {{ params: Promise<{ id: string }> }} context
 */
export async function POST(request, { params }) {
  const refused = refuseUnlessAllowed(request);
  if (refused) return refused;

  const { id } = await params;
  try {
    const result = await discardProposal(id);
    if (result.ok) return NextResponse.json({ ok: true });
    console.error('[actions] could not discard proposal ' + id + ':', result.error);
    return NextResponse.json({ status: 'error', reason: result.reason, message: result.error }, { status: result.reason === 'not-found' ? 404 : 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[actions] could not discard proposal ' + id + ':', message);
    return NextResponse.json({ status: 'error', reason: 'failed', message }, { status: 400 });
  }
}
