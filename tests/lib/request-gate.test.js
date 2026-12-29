/**
 * The request gate (ADR 0107): what the Mac's own browser may be made to
 * send by a page that is not this app. The app itself, a script on the Mac,
 * the phone Shortcut and the app opened over the tailnet pass as before.
 */

import { describe, expect, it } from 'vitest';

import { refuseForeignRequest } from '@/lib/request-gate.js';

/**
 * @param {string} path
 * @param {{ method?: string, headers?: Record<string, string> }} [init]
 */
const request = (path, { method = 'GET', headers = {} } = {}) =>
  new Request('http://127.0.0.1:3000' + path, { method, headers: { host: '127.0.0.1:3000', ...headers } });

/** @param {Request} asked @param {string | null} [baseUrl] */
const status = (asked, baseUrl = null) => refuseForeignRequest(asked, { baseUrl, token: null })?.status ?? 200;

describe('the request gate', () => {
  it('lets the app itself through: a page, a read, and a write from its own origin', () => {
    expect(status(request('/'))).toBe(200);
    expect(status(request('/api/captures', { headers: { 'sec-fetch-site': 'same-origin' } }))).toBe(200);
    expect(status(request('/api/capture', { method: 'POST', headers: { origin: 'http://127.0.0.1:3000', 'sec-fetch-site': 'same-origin' } }))).toBe(200);
    expect(status(request('/api/tasks/task_1', { method: 'DELETE', headers: { origin: 'http://127.0.0.1:3000' } }))).toBe(200);
  });

  it('answers to localhost and to the IPv6 loopback too, on any port', () => {
    expect(status(request('/', { headers: { host: 'localhost:3100' } }))).toBe(200);
    expect(status(request('/', { headers: { host: '[::1]:3000' } }))).toBe(200);
    expect(status(request('/api/capture', { method: 'POST', headers: { host: 'localhost:3100', origin: 'http://localhost:3100' } }))).toBe(200);
  });

  it('lets a script on the Mac through: no Origin, no Sec-Fetch-Site', () => {
    expect(status(request('/api/capture', { method: 'POST', headers: { 'content-type': 'application/json' } }))).toBe(200);
  });

  it('refuses a name that is not this Mac: a page read through DNS rebinding', () => {
    expect(status(request('/money', { headers: { host: 'evil.example:3000' } }))).toBe(403);
    expect(status(request('/api/captures', { headers: { host: 'evil.example:3000' } }))).toBe(403);
    expect(status(request('/api/tasks/task_1', { method: 'DELETE', headers: { host: 'evil.example:3000', origin: 'http://evil.example:3000' } }))).toBe(403);
    expect(status(request('/', { headers: { host: '127.0.0.1.evil.example' } }))).toBe(403);
    expect(status(request('/', { headers: { host: 'not a host' } }))).toBe(403);
  });

  it('refuses a write another site makes the browser send', () => {
    const plain = { 'content-type': 'text/plain' };
    expect(status(request('/api/capture', { method: 'POST', headers: { ...plain, origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' } }))).toBe(403);
    // An older browser sends no Sec-Fetch-Site: the Origin alone says it.
    expect(status(request('/api/capture', { method: 'POST', headers: { ...plain, origin: 'https://evil.example' } }))).toBe(403);
    // Another server on this Mac, on another port, is another origin.
    expect(status(request('/api/capture', { method: 'POST', headers: { origin: 'http://127.0.0.1:5173', 'sec-fetch-site': 'same-site' } }))).toBe(403);
    expect(status(request('/api/capture', { method: 'POST', headers: { origin: 'http://localhost:3000' } }))).toBe(403);
    // A sandboxed frame or a file opened from disk.
    expect(status(request('/api/capture', { method: 'POST', headers: { origin: 'null' } }))).toBe(403);
    expect(status(request('/api/voice', { method: 'POST', headers: { 'sec-fetch-site': 'cross-site' } }))).toBe(403);
  });

  it('lets a link from another site open a page: a read changes nothing and cannot be read back', () => {
    expect(status(request('/journal', { headers: { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' } }))).toBe(200);
    expect(status(request('/', { headers: { 'sec-fetch-site': 'none' } }))).toBe(200);
  });

  it('answers to the address the app is reached at from the phone, and to a tailnet name', () => {
    const headers = { host: 'phone.example.org' };
    expect(status(request('/', { headers }))).toBe(403);
    expect(status(request('/', { headers }), 'https://phone.example.org')).toBe(200);
    expect(status(request('/api/checkin', { method: 'POST', headers: { ...headers, origin: 'https://phone.example.org' } }), 'https://phone.example.org')).toBe(200);
    // Only Tailscale hands out a name under ts.net, and never for this Mac's loopback.
    const tailnet = { host: 'mac.tail1234.ts.net', 'x-forwarded-for': '100.64.0.7' };
    expect(status(request('/', { headers: tailnet }))).toBe(200);
    expect(status(request('/api/checkin', { method: 'POST', headers: { ...tailnet, origin: 'https://mac.tail1234.ts.net', 'sec-fetch-site': 'same-origin' } }))).toBe(200);
    expect(status(request('/api/checkin', { method: 'POST', headers: { ...tailnet, origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' } }))).toBe(403);
    expect(status(request('/', { headers: { host: 'ts.net.evil.example' } }))).toBe(403);
  });

  it('takes the origin a forwarding proxy names, when the proxy rewrote the host', () => {
    const headers = { host: '127.0.0.1:3000', 'x-forwarded-host': 'mac.tail1234.ts.net', origin: 'https://mac.tail1234.ts.net' };
    expect(status(request('/api/checkin', { method: 'POST', headers }))).toBe(200);
    expect(status(request('/api/checkin', { method: 'POST', headers: { ...headers, origin: 'https://evil.example' } }))).toBe(403);
  });

  it('lets the phone Shortcut through by its token, and is not opened by a forged forward', () => {
    const shortcut = request('/api/capture', { method: 'POST', headers: { host: 'anything.example', 'x-forwarded-for': '100.64.0.7', authorization: 'Bearer s3cret' } });
    expect(refuseForeignRequest(shortcut, { baseUrl: null, token: 's3cret' })).toBeNull();
    expect(refuseForeignRequest(shortcut, { baseUrl: null, token: 'another' })?.status).toBe(403);
    expect(refuseForeignRequest(shortcut, { baseUrl: null, token: null })?.status).toBe(403);
    // A rebinding page may add any header it likes: a forward it claims opens nothing.
    expect(status(request('/money', { headers: { host: 'evil.example:3000', 'x-forwarded-for': '100.64.0.7' } }))).toBe(403);
    expect(status(request('/money', { headers: { host: 'evil.example:3000', 'tailscale-user-login': 'me@example.com' } }))).toBe(403);
  });
});
