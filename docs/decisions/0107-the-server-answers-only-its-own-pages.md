# 0107. The server answers only its own pages

- **Status** accepted
- **Date** 2026-12-29
- **Amends** [0032](0032-a-private-network-is-not-going-online.md) (listening on 127.0.0.1 was taken as the whole boundary)

## Context

The server listens on 127.0.0.1 and has no login: it was taken that only this
Mac reaches it. The browser on this Mac reaches it too, for any page that asks.
Tried on a production build with demo data:

- A page of another site sent `POST /api/capture` as `text/plain`, which a
  browser sends without asking first. The route parsed it and filed a task.
- A request naming another host (`Host: evil.example`) got `/money` back. That
  is DNS rebinding: a name the attacker owns resolves to 127.0.0.1, the browser
  takes their page and this server for one origin, and the page reads
  everything and can delete it.

The phone gate (ADR 0032) does not see either: it asks for the token only from
requests `tailscale serve` forwarded.

## Decision

- **One check before every page and every route**, in `proxy.js`, with the
  rules in `lib/request-gate.js`. A refusal is a 403 that says why.
- **A request is answered only by a name that is this Mac's**: `127.0.0.1`,
  `localhost`, `[::1]`, the host of `PERSONALOS_BASE_URL`, or a name under
  `.ts.net`. Nobody can point a `.ts.net` name at a loopback address, so a
  tailnet name cannot be rebound.
- **A request that changes something must come from this origin.** The
  browser's `Sec-Fetch-Site` decides when it is there (`same-origin`, or
  `none` for a request the user made); otherwise `Origin` must name the host
  the request came by.
- **A request with neither header passes.** It is not a browser: a script on
  the Mac, `curl`, the Shortcut. A process on the Mac can read the data file
  anyway.
- **The phone token passes**, and no forwarding header opens anything: a
  rebinding page can write `X-Forwarded-For` itself.
- **Reading by a link from elsewhere stays allowed**: the link under the
  evening reminder opens the app.

## Alternatives considered

- **A check in each route.** Fifty-eight routes and every page; the next one
  added would be open. The store rule has the same shape: one door.
- **A login.** The right answer once the app is reachable from more than one
  device with no tailnet in between. Here it would add a password to a server
  only its owner reaches, and not stop a cross-site write on its own.
- **Refusing every request without `Origin`.** It would break `curl`, the
  scripts and the Shortcut for nothing: a browser always says where a write
  comes from.

## Consequences

- The app opened by another name (a LAN address, a custom domain) is refused
  until `PERSONALOS_BASE_URL` names it. The 403 says so.
- The phone gate is unchanged and still covers only the routes it is called
  in; putting every route behind the token for forwarded requests is its own
  change.
- A browser too old to send `Sec-Fetch-Site` or `Origin` on a write is not
  covered. None current is.
- Static files under `/_next/static` are not checked: they are the same for
  everyone and are in the public repository.
