/**
 * The request gate (ADR 0107): the check every request passes before a page
 * is rendered or a route runs, called from `proxy.js`.
 *
 * The server listens on 127.0.0.1 only (ADR 0032), but the browser on this
 * Mac reaches that address for any page that asks it to. Two things a page
 * that is not this app could do, and what stops each:
 *
 * - **Read and write as the app, by DNS rebinding.** A name the attacker
 *   owns is made to resolve to 127.0.0.1, so their page and this server are
 *   one origin to the browser. The request then names their host: a request
 *   is answered only when its `Host` is this Mac's loopback, the address in
 *   `PERSONALOS_BASE_URL`, or a tailnet name.
 * - **Write across sites.** A form or a `fetch` from another site reaches a
 *   route without reading the answer. A request that changes something is
 *   answered only when the browser says it comes from this origin.
 *
 * A request with the phone token passes: the token says who it is from
 * (lib/phone-gate.js, which still makes its own check in the routes the
 * tailnet reaches). A request with no `Origin` and no `Sec-Fetch-Site` is
 * not from a browser -- a script on the Mac, `curl`, the Shortcut -- and a
 * process on the Mac can already read the data file.
 *
 * Nothing here trusts a forwarding header to open anything: a rebinding
 * page writes its own.
 */

import { env } from './config/env.js';
import { carriesToken } from './phone-gate.js';

/** The names this Mac answers to on its own loopback. */
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

/**
 * The domain Tailscale names a tailnet's machines under. Only Tailscale
 * answers for it, and never with a loopback address, so no page can rebind
 * a name under it to this server.
 */
const TAILNET_SUFFIX = '.ts.net';

/** A request that changes nothing: a page opened from a link elsewhere is one. */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * The hostname of a `Host` header or of an address, lower case and without
 * its port; null when it is not one.
 *
 * @param {string | null} value `127.0.0.1:3000`, or `https://example.org`
 * @returns {{ hostname: string, host: string } | null}
 */
function hostOf(value) {
  if (value === null || value.trim() === '') return null;
  try {
    const url = new URL(value.includes('://') ? value : 'http://' + value.trim());
    return url.hostname === '' ? null : { hostname: url.hostname.toLowerCase(), host: url.host.toLowerCase() };
  } catch {
    return null;
  }
}

/**
 * @param {string} hostname
 * @param {string | null} baseHostname the hostname of PERSONALOS_BASE_URL
 * @returns {boolean}
 */
function isOwnName(hostname, baseHostname) {
  return LOOPBACK_HOSTS.has(hostname) || hostname === baseHostname || hostname.endsWith(TAILNET_SUFFIX);
}

/**
 * Call before anything else. Returns the 403 to send back, or null when the
 * request may go on.
 *
 * @param {Request} request
 * @param {{ baseUrl?: string | null, token?: string | null }} [options] the
 *   configured address and phone token; the environment's by default
 * @returns {Response | null}
 */
export function refuseForeignRequest(request, { baseUrl = env.baseUrl, token = env.phoneToken } = {}) {
  if (carriesToken(request, token)) return null;

  const base = hostOf(baseUrl);
  const host = hostOf(request.headers.get('host'));
  if (host === null || !isOwnName(host.hostname, base?.hostname ?? null)) {
    return refusal('this server does not answer to that name; to reach the app at another address, set PERSONALOS_BASE_URL to it');
  }

  if (SAFE_METHODS.has(request.method.toUpperCase())) return null;

  // The browser's own word for where the request comes from, when it gives one.
  const site = request.headers.get('sec-fetch-site');
  if (site !== null) return site === 'same-origin' || site === 'none' ? null : refusal('a request from another site changes nothing here');

  // An older browser: the Origin, against the name the request came by -- or
  // the one a forwarding proxy says it came by, when it rewrote the host.
  const origin = request.headers.get('origin');
  if (origin === null) return null;
  const from = hostOf(origin);
  const forwarded = hostOf(request.headers.get('x-forwarded-host'));
  const own = from !== null && (from.host === host.host || from.host === forwarded?.host || from.host === base?.host);
  return own ? null : refusal('a request from another site changes nothing here');
}

/** @param {string} error */
function refusal(error) {
  return Response.json({ error }, { status: 403 });
}
