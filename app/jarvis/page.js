import ReadingImport from '@/components/ReadingImport.js';
import RunLog from '@/components/RunLog.js';
import YourMoves from '@/components/YourMoves.js';
import { toDayKey } from '@/lib/domain/dates.js';
import { runLogView } from '@/lib/domain/derive/run-log.js';
import { getReadingSessions, getRuns } from '@/lib/store.js';
import { readYourMoves } from '@/lib/your-moves.js';
import { MODEL_PRICES, SCHEDULES } from '@/personalos.config.js';

export const dynamic = 'force-dynamic';

/**
 * The Jarvis place, first step (ADR 0079): where the system's own side is
 * read. For now, the run log (#289, spec #285, once under Manage at
 * `/manage/runs`, which redirects here): whether anything that runs on its
 * own is broken, in one look. Questions are asked from the bar on every
 * page, as before; their answers are not kept yet, by choice (ADR 0079). Each configured schedule with its last run
 * and when it is next due, then the runs, newest first. Above them, while
 * there is any, Your move (ADR 0096): what only you can do on the Mac, with
 * the commands to paste. Below them, Reading (ADR 0110): where the e-reader's
 * sessions file is given.
 *
 * Reads saved values only (rule 3): the run log from the store, "next due"
 * from the scheduler's own derivation. Opening it starts no run and calls no
 * model and no integration. The cost of a model run is derived from its
 * tokens for display, never stored.
 */
export default async function JarvisScreen() {
  const [runs, moves, sessions] = await Promise.all([getRuns(), readYourMoves(), getReadingSessions()]);
  const lastSession = sessions.at(-1);
  const view = runLogView({ schedules: SCHEDULES, runs, now: new Date() });

  return (
    <section id="screen-jarvis" className="screen is-active">
      <div className="screen-grid">
        <header className="span-12 runlog-head">
          <h1 className="headline">Jarvis</h1>
          <p className="caption">Ask anything from the bar below. Here: what runs on its own, and how it went.</p>
        </header>
        <YourMoves moves={moves} />
        <RunLog view={view} prices={MODEL_PRICES} />
        <ReadingImport count={sessions.length} lastDay={lastSession === undefined ? null : toDayKey(new Date(lastSession.startedAt))} />
      </div>
    </section>
  );
}
