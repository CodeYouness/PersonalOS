import { refuseForeignRequest } from './lib/request-gate.js';

/**
 * Runs before every page and every route (Next's request proxy, see
 * node_modules/next/dist/docs/app/api-reference/file-conventions/proxy.md):
 * the one place that decides whether a request is answered at all
 * (ADR 0107). The rule is lib/request-gate.js.
 *
 * @param {Request} request
 */
export function proxy(request) {
  return refuseForeignRequest(request) ?? undefined;
}

export const config = {
  // Everything but the build's own static files, which hold no data.
  matcher: ['/((?!_next/static|_next/image).*)'],
};
