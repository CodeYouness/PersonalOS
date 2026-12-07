'use client';

import { useState } from 'react';

/**
 * Lines to paste in Terminal, shown as they are, with a button that copies
 * them whole (ADR 0096). Where the clipboard is refused -- a page reached
 * over plain http from another machine -- the lines are still there to
 * select by hand, and the button says so.
 *
 * @param {{ command: string }} props
 */
export default function CopyCommand({ command }) {
  const [state, setState] = useState(/** @type {'idle' | 'copied' | 'refused'} */ ('idle'));

  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setState('copied');
    } catch {
      setState('refused');
    }
  }

  return (
    <div className="move-command">
      <pre>
        <code>{command}</code>
      </pre>
      <button type="button" className="btn-ghost move-copy" onClick={copy}>
        {state === 'copied' ? 'Copied' : state === 'refused' ? 'Select and copy' : 'Copy'}
      </button>
    </div>
  );
}
