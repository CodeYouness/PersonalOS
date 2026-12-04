import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

/** The run log moved to the Jarvis place (ADR 0079); an old address lands there. */
export default function RunLogRedirect() {
  redirect('/jarvis');
}
