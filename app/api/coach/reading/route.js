import { NextResponse } from 'next/server';

import { readingInputs } from '@/lib/coach/inputs.js';
import { readWeek } from '@/lib/coach/reading.js';
import { isDayKey, today, weekDayKeys } from '@/lib/domain/dates.js';
import { recordRun } from '@/lib/store.js';

export const dynamic = 'force-dynamic';

/**
 * The coach reads a week (ADR 0091), on your command: the Review screen's
 * button, never a page load (rule 3) and never a schedule (ADR 0037). Body:
 * `{ week }`, the week's Monday, not after the current week.
 *
 * Model only, like extraction, and answered the same way: `outcome:
 * 'reading'` with its checked items and how many were dropped; `no-model`
 * as a 200; `failed` as a 502 the screen offers to retry. Nothing is stored
 * but the run (who, engine, model, tokens, outcome): an item is kept only
 * when you keep it, through `/api/insights`.
 *
 * @param {Request} request
 */
export async function POST(request) {
  const body = await request.json().catch(() => null);
  const week = body?.week;
  if (!isDayKey(week) || weekDayKeys(week)[0] !== week) {
    return NextResponse.json({ status: 'error', message: 'week must be a Monday as YYYY-MM-DD' }, { status: 400 });
  }
  const todayKey = today();
  if (week > weekDayKeys(todayKey)[0]) {
    return NextResponse.json({ status: 'error', message: 'a week that has not started has nothing to read' }, { status: 400 });
  }

  const startedAt = new Date();
  const { input, said } = await readingInputs(week, todayKey);
  const reading = await readWeek(input, said);
  if (reading.outcome === 'no-model') return NextResponse.json({ outcome: 'no-model' });

  try {
    await recordRun({
      schedule: 'weekly-reading',
      startedBy: 'user',
      engine: 'strong-model',
      startedAt: startedAt.toISOString(),
      durationMs: Date.now() - startedAt.getTime(),
      outcome: reading.outcome === 'reading' ? 'ok' : 'failed',
      reason: reading.outcome === 'reading' ? '' : 'the model did not answer',
      model: reading.model,
      inputTokens: reading.usage?.inputTokens ?? null,
      outputTokens: reading.usage?.outputTokens ?? null,
    });
  } catch (error) {
    // The run log is a record of the reading, not part of it.
    console.error('[coach] could not record the run:', error instanceof Error ? error.message : String(error));
  }

  if (reading.outcome === 'failed') return NextResponse.json({ outcome: 'failed' }, { status: 502 });
  return NextResponse.json({ outcome: 'reading', items: reading.items, dropped: reading.dropped });
}
