/**
 * Lines of the check-in's receipt (ADR 0037, docs/domain.md "Receipt"): one
 * line per thing filed, in the order it was made, newest last. The panel
 * shows what the small model filed from a note this way -- shown nowhere
 * else, so it keeps its Undo -- and what was not filed from the last one.
 * A done line that can still be undone offers Undo, named after the line;
 * an undone one is struck through; a rejected or failed one says why. A
 * proposal -- money read off the note, not spent until you say so (ADR
 * 0075) -- offers Accept and Discard; a discarded one is struck through. Pure:
 * the lines, which undo is running and why one was refused come in as props.
 *
 * A rejected line's text already carries its reason ("Not done: ..."), so
 * the reason is not said twice.
 *
 * @param {{
 *   title?: string,
 *   lines: readonly import('@/lib/actions/registry.js').ReceiptLine[],
 *   errors: Readonly<Record<string, string>>,
 *   pending: string | null,
 *   onUndo: (actionId: string) => void,
 *   onAccept?: (actionId: string) => void,
 *   onDiscard?: (actionId: string) => void,
 * }} props `errors` why an undo was refused, by action id; `pending` the
 *   panel's running request, `undo:<actionId>` for an undo
 */
export function CheckinReceipt({ title = 'Filed from your note', lines, errors, pending, onUndo, onAccept = () => {}, onDiscard = () => {} }) {
  return (
    <section className="checkin-receipt" aria-label={title}>
      <span className="eyebrow">{title}</span>
      <ol className="checkin-lines">
        {lines.map((line, index) => {
          const actionId = line.actionId;
          const refused = actionId === null ? undefined : errors[actionId];
          return (
            <li key={actionId ?? 'unkept-' + index} className={'checkin-receipt-line is-' + line.status}>
              <span className="checkin-receipt-text">{line.status === 'undone' || line.status === 'discarded' ? <s>{line.text}</s> : line.text}</span>
              {line.status === 'undone' && <span className="caption">Undone</span>}
              {line.status === 'discarded' && <span className="caption">Discarded</span>}
              {line.status === 'proposed' && actionId !== null && (
                <>
                  <span className="caption">Proposed</span>
                  <button type="button" className="btn-ghost" aria-label={'Accept ' + line.text} disabled={pending !== null} onClick={() => onAccept(actionId)}>
                    Accept
                  </button>
                  <button type="button" className="link-btn" aria-label={'Discard ' + line.text} disabled={pending !== null} onClick={() => onDiscard(actionId)}>
                    Discard
                  </button>
                </>
              )}
              {line.status === 'done' && line.undoable && actionId !== null && (
                <button
                  type="button"
                  className="btn-ghost"
                  aria-label={'Undo ' + line.text}
                  disabled={pending !== null}
                  onClick={() => onUndo(actionId)}
                >
                  Undo
                </button>
              )}
              {line.error !== null && !line.text.includes(line.error) && (
                <span className="caption is-error" role="status">
                  {line.error}
                </span>
              )}
              {refused !== undefined && (
                <span className="caption is-error" role="status">
                  {refused}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
