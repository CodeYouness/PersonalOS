import { NextResponse } from 'next/server';

import { deleteExperiment, getExperiment, updateExperiment } from '@/lib/store.js';

export const dynamic = 'force-dynamic';

/**
 * Read one experiment, so a panel whose write was refused shows what is
 * really saved.
 *
 * @param {Request} _request
 * @param {{ params: Promise<{ id: string }> }} context
 */
export async function GET(_request, { params }) {
  const { id } = await params;
  const experiment = await getExperiment(id);
  if (experiment === null) {
    return NextResponse.json({ status: 'error', message: 'no experiment with id ' + id }, { status: 404 });
  }
  return NextResponse.json({ ok: true, experiment });
}

/**
 * Correct an experiment (ADR 0089). What may change depends on whether it is
 * closed, so the store decides, not this route: open, the change, the measure
 * and its days; closed, the verdict and the note.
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
  if ((await getExperiment(id)) === null) {
    return NextResponse.json({ status: 'error', message: 'no experiment with id ' + id }, { status: 404 });
  }

  try {
    return NextResponse.json({ ok: true, experiment: await updateExperiment(id, body) });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[experiments] could not update experiment ' + id + ':', message);
    return NextResponse.json({ status: 'error', message }, { status: 400 });
  }
}

/**
 * Delete an experiment, after the screen has asked. Its events stay: they
 * say what happened, as a deleted review's do.
 *
 * @param {Request} _request
 * @param {{ params: Promise<{ id: string }> }} context
 */
export async function DELETE(_request, { params }) {
  const { id } = await params;
  if ((await getExperiment(id)) === null) {
    return NextResponse.json({ status: 'error', message: 'no experiment with id ' + id }, { status: 404 });
  }

  try {
    await deleteExperiment(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[experiments] could not delete experiment ' + id + ':', message);
    return NextResponse.json({ status: 'error', message }, { status: 400 });
  }
}
