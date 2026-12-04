import { redirect } from 'next/navigation';

import { COMMITMENTS_ADDRESS, taskAddress } from '@/lib/domain/addresses.js';

export const dynamic = 'force-dynamic';

/**
 * The CRM screen is gone (ADR 0074): its tasks are Today's Commitments, and a
 * task's panel opens over Today. `/crm` stays as a redirect so an address
 * saved before -- an answer's citation, a bookmark -- keeps landing:
 * `/crm?task=<id>` opens that task, anything else the Commitments section.
 * `?view=person` is dropped: the By person view is frozen (ADR 0037).
 *
 * @param {{ searchParams: Promise<{ task?: string | string[] }> }} props
 */
export default async function CrmRedirect({ searchParams }) {
  const { task } = await searchParams;
  redirect(typeof task === 'string' && task !== '' ? taskAddress(task) : COMMITMENTS_ADDRESS);
}
