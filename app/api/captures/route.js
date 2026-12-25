import { NextResponse } from 'next/server';

import { formatEuro, formatWeight } from '@/components/format.js';
import { refuseUnlessAllowed } from '@/lib/phone-gate.js';
import { limits } from '@/personalos.config.js';
import { getCaptureProducedRecords, getCaptures, isCaptureRecordLocked } from '@/lib/store.js';

export const dynamic = 'force-dynamic';

/**
 * The read side of the capture log drawer (roadmap item 11). Each capture is
 * enriched with what it produced, if there is still something to find, and
 * whether that record has been touched since the capture created it. Nothing
 * downstream uses `locked` yet -- Undo and Refile (#22, #23) do -- but
 * computing it here means those tickets never have to revisit this endpoint.
 *
 * @param {Request} request
 */
export async function GET(request) {
  const refused = refuseUnlessAllowed(request);
  if (refused) return refused;

  try {
    const captures = await getCaptures({ limit: limits.captureLogCount });
    const rows = await Promise.all(captures.map(enrichCapture));
    return NextResponse.json({ captures: rows });
  } catch (error) {
    // Never an empty catch: a swallowed error here would render as an
    // honest-looking empty log instead of the outage it actually is.
    const message = error instanceof Error ? error.message : String(error);
    console.error('[captures] could not read the capture log:', message);
    return NextResponse.json({ status: 'error', message }, { status: 500 });
  }
}

/** @param {import('@/lib/domain/types.js').Capture} capture */
async function enrichCapture(capture) {
  const records = await getCaptureProducedRecords(capture);
  return {
    id: capture.id,
    text: capture.text,
    destination: capture.destination,
    route: capture.route,
    origin: capture.origin,
    createdAt: capture.createdAt,
    saidAt: capture.saidAt,
    produced: records.length === 0 ? null : { id: records[0].id, title: records.map(producedTitle).join(' · ') },
    locked: records.some(isCaptureRecordLocked),
  };
}

/**
 * What the drawer calls the record: a task's or appointment's title, a goal's
 * or meal's name, a weight's value and unit, a transaction's description
 * and amount.
 *
 * @param {Awaited<ReturnType<typeof getCaptureProducedRecords>>[number]} record
 * @returns {string}
 */
function producedTitle(record) {
  if ('title' in record) return record.title;
  if ('name' in record) return record.name;
  if ('description' in record) return record.description + ' ' + formatEuro(record.amount, { cents: true });
  return formatWeight(record.value) + ' ' + record.unit;
}
