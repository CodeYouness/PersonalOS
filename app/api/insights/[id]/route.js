import { NextResponse } from 'next/server';

import { deleteInsight } from '@/lib/store.js';

export const dynamic = 'force-dynamic';

/**
 * Forget a kept item of the weekly reading (ADR 0091). 404 when there is
 * none with that id.
 *
 * @param {Request} _request
 * @param {{ params: Promise<{ id: string }> }} context
 */
export async function DELETE(_request, { params }) {
  const { id } = await params;
  if (!(await deleteInsight(id))) {
    return NextResponse.json({ status: 'error', message: 'no item with id ' + id }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
