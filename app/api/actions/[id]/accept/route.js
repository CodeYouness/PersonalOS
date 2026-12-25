import { NextResponse } from 'next/server';

import { acceptProposal } from '@/lib/actions/registry.js';
import { refuseUnlessAllowed } from '@/lib/phone-gate.js';

export const dynamic = 'force-dynamic';

/**
 * Accepts a proposal (ADR 0080): the action is made as it was proposed,
 * checked again first, and its line becomes an ordinary one that can be
 * undone. Gated like Undo (../undo/route.js). The refusal lives in the
 * registry -- not found, not a proposal waiting, refused by its own rules
 * now, failed -- and the route only maps it: 404 for one that does not
 * exist, 400 for the rest, with the reason.
 *
 * An optional JSON body `{ accountId }` is the account picked for money that
 * named none (ADR 0100); whether it can take the money is the registry's to say.
 *
 * @param {Request} request
 * @param {{ params: Promise<{ id: string }> }} context
 */
export async function POST(request, { params }) {
  const refused = refuseUnlessAllowed(request);
  if (refused) return refused;

  const { id } = await params;
  const text = await request.text();
  let accountId;
  if (text !== '') {
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    if (typeof body !== 'object' || body === null || Array.isArray(body) || Object.keys(body).some((key) => key !== 'accountId') || (body.accountId !== undefined && typeof body.accountId !== 'string')) {
      return NextResponse.json({ status: 'error', reason: 'refused', message: 'the body must be { accountId }, an account id' }, { status: 400 });
    }
    accountId = body.accountId;
  }
  try {
    const result = await acceptProposal(id, { accountId });
    if (result.ok) return NextResponse.json({ ok: true });
    console.error('[actions] could not accept proposal ' + id + ':', result.error);
    return NextResponse.json({ status: 'error', reason: result.reason, message: result.error }, { status: result.reason === 'not-found' ? 404 : 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[actions] could not accept proposal ' + id + ':', message);
    return NextResponse.json({ status: 'error', reason: 'failed', message }, { status: 400 });
  }
}
