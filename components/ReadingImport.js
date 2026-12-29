'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { dayHeading } from '@/components/format.js';
import { messageOf, request } from '@/components/request.js';

/**
 * What an import did, in one sentence.
 *
 * @param {{ created: number, updated: number, unchanged: number }} result
 * @returns {string}
 */
export function importSaid({ created, updated, unchanged }) {
  if (created === 0 && updated === 0) return 'Nothing new in this file.';
  return 'Imported: ' + created + ' new' + (updated > 0 ? ', ' + updated + ' changed' : '') + (unchanged > 0 ? ', ' + unchanged + ' already here' : '') + '.';
}

/**
 * The Reading card on the Jarvis screen (ADR 0110): how far the e-reader's
 * sessions go, and where to give the next file. The page is re-read after a
 * request, refused or not, so the card says what the store holds.
 *
 * @param {{ count: number, lastDay: string | null }} props `lastDay` the day of the latest session
 */
export default function ReadingImport({ count, lastDay }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(/** @type {{ text: string, failed: boolean } | null} */ (null));

  /** @param {HTMLInputElement} input */
  async function give(input) {
    const file = input.files?.[0];
    if (file === undefined || busy) return;
    setBusy(true);
    setSaid(null);
    try {
      const result = await request('/api/reading/import', { method: 'POST', headers: { 'content-type': 'text/csv' }, body: await file.text() });
      setSaid({ text: importSaid(result), failed: false });
    } catch (caught) {
      setSaid({ text: messageOf(caught), failed: true });
    }
    // Emptied, so the same file can be given again.
    input.value = '';
    setBusy(false);
    router.refresh();
  }

  return (
    <section id="reading-import" className="card span-12" aria-labelledby="reading-import-title" aria-busy={busy}>
      <div className="card-head">
        <h2 id="reading-import-title" className="eyebrow">
          Reading
        </h2>
        <span className="caption num">{lastDay === null ? 'Nothing imported yet' : count + (count === 1 ? ' session' : ' sessions') + ', the last on ' + dayHeading(lastDay)}</span>
      </div>
      <div className="card-body">
        <label className="caption" htmlFor="reading-file">
          In Almanac, open Settings and download your sessions, then choose the file here. The check-in shows the minutes of each day.
        </label>
        <p>
          <input id="reading-file" type="file" accept=".csv,text/csv" disabled={busy} onChange={(event) => give(event.currentTarget)} />
        </p>
        {said !== null && (
          <p className={'caption' + (said.failed ? ' is-error' : '')} role="status">
            {said.text}
          </p>
        )}
      </div>
    </section>
  );
}
