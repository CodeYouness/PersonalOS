import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

/**
 * Finances is Money (ADR 0075), the place's name in ADR 0037. `/finances`
 * stays as a redirect, every parameter kept, so an address saved before --
 * an answer's citation, a bookmark -- keeps landing on the same view.
 *
 * @param {{ searchParams: Promise<Record<string, string | string[] | undefined>> }} props
 */
export default async function FinancesRedirect({ searchParams }) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    for (const one of Array.isArray(value) ? value : value === undefined ? [] : [value]) params.append(key, one);
  }
  const query = params.toString();
  redirect(query === '' ? '/money' : '/money?' + query);
}
