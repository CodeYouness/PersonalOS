'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

import { CAPTURE_LOG_OPEN_EVENT } from '@/components/captureLog.js';
import CaptureLogDrawer from '@/components/CaptureLogDrawer.js';

/**
 * The shell's persistent top navigation, ported from design/mockup.html.
 *
 * The brand is the way Home (ADR 0049), as is customary: "PersonalOS" links
 * to `/`, named "PersonalOS, home" -- its word is hidden on a phone, its mark
 * stays -- and is the current page there. Home is not a nav item; it holds
 * the commitments the CRM screen used to (ADR 0074).
 *
 * Goals (#96), Journal (#159), Nutrition
 * (#69) and Finances (#113) have screens behind them and are links. The mockup's "Nutrition & Health" became Nutrition, after
 * Habits, when its first card landed (docs/spec.md); Health joins that screen
 * later, and Review (#239) is a link too. A screen not built yet would be
 * shown, not hidden -- a nav item that vanished would read as a bug -- and
 * renders disabled instead of a dead link (`href: null`); none is left.
 *
 * Client component because the captures toggle opens the capture log drawer
 * (roadmap item 11) and this is where that open/closed state lives -- along
 * with, since #21, the fetches behind Delete/Undo/Refile, and since #38 the
 * `usePathname` that decides which nav item is the current one.
 *
 * Two elements from the mockup's topbar are still left out rather than shown
 * with fake data: the date caption (the check-in's headline names the day,
 * and a second one here would be two places computing "today"), and the
 * (unset) command-palette shortcut.
 */

/**
 * The places first, in ADR 0037's order -- Today is the brand (ADR 0049),
 * then Journal, Review, Money (ADR 0075) and Jarvis -- and after a hairline
 * the screens that are not places: Goals, and Nutrition & Health, frozen
 * (ADR 0077). The CRM left the nav for Today's Commitments (ADR 0074),
 * Habits for Review (ADR 0076). A screen with an `href` is a link; one
 * without is not built yet and renders disabled in place -- Jarvis, until
 * it is -- so graduating a screen never shuffles the positions of the others.
 *
 * @type {{ label: string, href: string | null, secondary?: boolean }[]}
 */
const SCREENS = [
  { label: 'Journal', href: '/journal' },
  { label: 'Review', href: '/review' },
  { label: 'Money', href: '/money' },
  { label: 'Jarvis', href: null },
  { label: 'Goals', href: '/goals', secondary: true },
  { label: 'Nutrition & Health', href: '/nutrition', secondary: true },
];

/**
 * The first screen that is not a place opens the second group, after a
 * hairline.
 *
 * @param {{ label: string, secondary?: boolean }} screen
 */
function navClass(screen) {
  const first = SCREENS.find((other) => other.secondary === true);
  return 'nav-item' + (screen.secondary ? ' is-secondary' : '') + (first === screen ? ' starts-group' : '');
}

/** @returns {Promise<import('@/components/CaptureLogDrawer.js').CaptureLogRow[]>} */
async function fetchCaptures() {
  const response = await fetch('/api/captures');
  const body = await response.json();
  if (!response.ok) throw new Error(body.message ?? 'Something went wrong');
  return Array.isArray(body.captures) ? body.captures : [];
}

export default function Topbar() {
  const pathname = usePathname();
  const [isLogOpen, setLogOpen] = useState(false);
  const [captures, setCaptures] = useState(
    /** @type {import('@/components/CaptureLogDrawer.js').CaptureLogRow[] | null} */ (null)
  );
  const [loadError, setLoadError] = useState(/** @type {string | null} */ (null));
  const [isCorrecting, setIsCorrecting] = useState(false);

  // Loaded once on mount, not only on first open -- the toggle's rules-count
  // badge (below) is a health signal meant to be visible before the user
  // ever opens the drawer -- and reloaded every time the drawer opens, so it
  // never shows a capture list from before the user's last few captures.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const rows = await fetchCaptures();
        if (cancelled) return;
        setCaptures(rows);
        setLoadError(null);
      } catch (error) {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : 'Could not reach the server');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isLogOpen]);

  /**
   * Runs a correction (delete/undo/refile), then reloads the list so the
   * drawer reflects whatever actually happened -- reconstructing the row
   * locally would mean re-deriving `produced`/`locked`, which only the
   * server can cheaply compute. Always refreshes, win or lose: a failed
   * write must never leave the screen telling a story that was never
   * saved (CLAUDE.md) -- the action might have partially succeeded before
   * failing.
   *
   * @param {string} url
   * @param {RequestInit} options
   */
  async function correct(url, options) {
    if (isCorrecting) return;
    setIsCorrecting(true);
    let actionError = null;
    try {
      const response = await fetch(url, options);
      const body = await response.json();
      if (!response.ok) throw new Error(body.message ?? 'Something went wrong');
    } catch (error) {
      actionError = error instanceof Error ? error.message : 'Could not reach the server';
    }

    try {
      setCaptures(await fetchCaptures());
      setLoadError(actionError);
    } catch (error) {
      setLoadError(actionError ?? (error instanceof Error ? error.message : 'Could not reach the server'));
    } finally {
      setIsCorrecting(false);
    }
  }

  // Anything on a page may ask for the log (Home's unclassified captures,
  // ADR 0040) without reaching into the shell's state.
  useEffect(() => {
    const open = () => setLogOpen(true);
    window.addEventListener(CAPTURE_LOG_OPEN_EVENT, open);
    return () => window.removeEventListener(CAPTURE_LOG_OPEN_EVENT, open);
  }, []);

  /** @param {string} id */
  const handleDelete = (id) => correct('/api/captures/' + id, { method: 'DELETE' });
  /** @param {string} id */
  const handleUndo = (id) => correct('/api/captures/' + id + '/undo', { method: 'POST' });
  /**
   * @param {string} id
   * @param {string} destination
   */
  const handleRefile = (id, destination) =>
    correct('/api/captures/' + id, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ destination }),
    });

  // Every capture the model did not file: by the rules, or not at all yet.
  const rulesCount = captures?.filter((capture) => capture.route !== 'model').length ?? 0;

  return (
    <>
      <header id="topbar">
        <Link href="/" className="brand" aria-label="PersonalOS, home" aria-current={pathname === '/' ? 'page' : undefined}>
          <svg className="brand-mark" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <rect x="1.5" y="1.5" width="17" height="17" rx="5" stroke="currentColor" strokeWidth="1.6" />
            <path
              d="M6 10.5l2.6 2.6L14 7.5"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className="brand-name">PersonalOS</span>
        </Link>

        <nav className="nav">
          {SCREENS.map((screen) =>
            screen.href === null ? (
              <button key={screen.label} className={navClass(screen)} disabled title="Not built yet">
                {screen.label}
              </button>
            ) : (
              <Link
                key={screen.label}
                href={screen.href}
                className={navClass(screen)}
                aria-current={pathname === screen.href ? 'page' : undefined}
              >
                {screen.label}
              </Link>
            )
          )}
        </nav>

        <div className="topbar-right">
          <button className="log-toggle" onClick={() => setLogOpen(true)}>
            <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <path d="M2 3.5h10M2 7h10M2 10.5h6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
            Captures
            {rulesCount > 0 && <span className="count has-rules num">{rulesCount}</span>}
          </button>
        </div>
      </header>

      {/* Sibling of #topbar, not a child: a filter or transform on #topbar
          would create a containing block for position:fixed descendants,
          clipping the drawer and scrim to the 56px topbar strip instead of
          the viewport. */}
      <CaptureLogDrawer
        isOpen={isLogOpen}
        onClose={() => setLogOpen(false)}
        captures={captures}
        error={loadError}
        onDelete={handleDelete}
        onUndo={handleUndo}
        onRefile={handleRefile}
        isCorrecting={isCorrecting}
      />
    </>
  );
}
