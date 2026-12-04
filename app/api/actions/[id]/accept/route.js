import { NextResponse } from 'next/server';

import { acceptProposal } from '@/lib/actions/registry.js';
import { refuseUnlessAllowed } from '@/lib/phone-gate.js';

export const dynamic = 'force-dynamic';

/**
 * Accepts a proposal (ADR 0075): the action is made as it was proposed,
 * checked again first, and its line becomes an ordinary one that can be
 * undone. Gated like Undo (../undo/route.js). The refusal lives in the
 * registry -- not found, not a proposal waiting, refused by its own rules
 * now, failed -- and the route only maps it: 404 for one that does not
 * exist, 400 for the rest, with the reason.
 *
 * @param {Request} request
 * @param {{ params: Promise<{ id: string }> }} context
 */
export async function POST(request, { params }) {
  const refused = refuseUnlessAllowed(request);
  if (refused) return refused;

  const { id } = await params;
  try {
    const result = await acceptProposal(id);
    if (result.ok) return NextResponse.json({ ok: true });
    console.error('[actions] could not accept proposal ' + id + ':', result.error);
    return NextResponse.json({ status: 'error', reason: result.reason, message: result.error }, { status: result.reason === 'not-found' ? 404 : 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[actions] could not accept proposal ' + id + ':', message);
    return NextResponse.json({ status: 'error', reason: 'failed', message }, { status: 400 });
  }
}
