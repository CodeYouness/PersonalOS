import { NextResponse } from 'next/server';

import { closeExperiment, getExperiment } from '@/lib/store.js';

export const dynamic = 'force-dynamic';

/**
 * A review closes an experiment (ADR 0089): a verdict from
 * EXPERIMENT_VERDICTS and an optional note, and one `experiment.closed`
 * event. Before its last day it ends early. 404 for an unknown experiment,
 * 400 when the store refuses -- one not started, or already closed.
 *
 * @param {Request} request
 * @param {{ params: Promise<{ id: string }> }} context
 */
export async function POST(request, { params }) {
  const { id } = await params;
  const body = await request.json().catch(() => null);
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ status: 'error', message: 'expected a JSON object' }, { status: 400 });
  }
  if ((await getExperiment(id)) === null) {
    return NextResponse.json({ status: 'error', message: 'no experiment with id ' + id }, { status: 404 });
  }

  try {
    const experiment = await closeExperiment(id, body);
    return NextResponse.json({ ok: true, experiment });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[experiments] could not close experiment ' + id + ':', message);
    return NextResponse.json({ status: 'error', message }, { status: 400 });
  }
}
