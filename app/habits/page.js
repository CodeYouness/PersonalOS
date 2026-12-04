import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

/**
 * The Habits screen is gone (ADR 0076): habits are ticked in Today's check-in
 * and read in Review, where its cards now sit. `/habits` stays as a redirect
 * so an address saved before -- an answer's citation, a bookmark -- lands on
 * them.
 */
export default function HabitsRedirect() {
  redirect('/review#habits');
}
