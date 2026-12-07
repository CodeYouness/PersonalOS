import CopyCommand from '@/components/CopyCommand.js';

/**
 * Your move (ADR 0096): what only you can do on the Mac, each with the
 * commands to paste in Terminal. A server component over `yourMoves`; it
 * starts nothing. Absent when there is nothing to do: the calm is the
 * schedules table below it.
 *
 * @param {{ moves: import('@/lib/domain/derive/your-moves.js').YourMove[] }} props
 */
export default function YourMoves({ moves }) {
  if (moves.length === 0) return null;
  return (
    <section id="your-move" className="card span-12" aria-labelledby="your-move-title">
      <div className="card-head">
        <h2 id="your-move-title" className="eyebrow">
          Your move
        </h2>
        <span className="caption">Only you can do these, in Terminal on the Mac.</span>
      </div>
      <div className="card-body">
        <ol className="moves">
          {moves.map((move) => (
            <li key={move.id} className="move" data-move={move.id}>
              <h3 className="move-title">
                <span className={'move-kind' + (move.kind === 'fix' ? ' is-fix' : '')}>
                  {move.kind === 'fix' ? 'Fix' : 'Set up'}
                </span>
                {move.title}
              </h3>
              <p className="caption">{move.why}</p>
              <ol className="move-steps">
                {move.steps.map((step, index) => (
                  <li key={index}>
                    <p>{step.text}</p>
                    {step.command !== null && <CopyCommand command={step.command} />}
                  </li>
                ))}
              </ol>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
