/**
 * The coach's weekly reading (ADR 0037, ADR 0091): one call to the strong
 * model, on your command only, never on a schedule and never when a page
 * loads (rule 3). Model only: a reading made up by rules would be the
 * reproach the coach exists not to make -- so with no model it says so.
 *
 * The answer is a handful of items, never records: nothing here writes. The
 * model's output is untrusted twice (CODING_STANDARDS.md). Its content: an
 * item of an unknown kind, with empty or over-long text, citing nothing or
 * something it was not given, or breaking one of the coach's rules
 * (lib/coach/rules.js) is dropped, and how many were is said. Whether it
 * finished: a reply cut off at the ceiling is a failure, never a reading.
 *
 * `readWeek` never throws a model failure at its caller: it is the `failed`
 * outcome, which the screen offers to retry.
 */

import { INSIGHT_KINDS, limits } from '../../personalos.config.js';
import { callTool } from '../ai/provider.js';
import { env, hasModelAccess } from '../config/env.js';
import { READING_TOOL, systemPrompt, weekMessage } from './prompt.js';
import { itemFaults } from './rules.js';

/**
 * @typedef {object} ReadingItem one item as the screen shows it
 * @property {'observation' | 'push' | 'proposal'} kind
 * @property {string} text
 * @property {import('./week.js').CitedRecord[]} cites what it rests on, each
 *   by its record's own ref and its words
 */

/**
 * @typedef {{ inputTokens: number, outputTokens: number } | null} Usage
 * @typedef {(
 *   { outcome: 'reading', items: ReadingItem[], dropped: number, model: string, usage: Usage } |
 *   { outcome: 'no-model' } |
 *   { outcome: 'failed', model: string, usage: Usage }
 * )} Reading `items` may be empty: a quiet week with nothing to say is a reading
 */

/**
 * @param {{ week: import('./prompt.js').ReadingWeek, refs: Map<string, import('./week.js').CitedRecord> }} input from `readingWeek`
 * @param {{ kept: string[], discarded: string[] }} said what was already kept or discarded about this week
 * @returns {Promise<Reading>}
 */
export async function readWeek(input, said) {
  if (!hasModelAccess()) return { outcome: 'no-model' };
  const model = env.models.coach;

  let reply;
  try {
    reply = await callTool({
      model,
      maxTokens: limits.coachMaxTokens,
      system: systemPrompt(said),
      tool: READING_TOOL,
      messages: [{ role: 'user', content: weekMessage(input.week) }],
    });
  } catch (error) {
    console.error('[coach] the model did not answer:', error);
    return { outcome: 'failed', model, usage: null };
  }
  // A reply cut off at the ceiling holds a short list, the last item
  // half-written, which would be offered as the whole reading.
  if (reply.stopReason === 'max_tokens') {
    console.error('[coach] the reading was cut off at max_tokens');
    return { outcome: 'failed', model, usage: reply.usage };
  }
  const { items, dropped } = checkReading(reply.input, input, said);
  return { outcome: 'reading', items, dropped, model, usage: reply.usage };
}

/**
 * The model's reading, checked: what survives is safe to show and keep.
 *
 * @param {unknown} raw the tool call's input
 * @param {{ week: import('./prompt.js').ReadingWeek, refs: Map<string, import('./week.js').CitedRecord> }} input
 * @param {{ kept: string[], discarded: string[] }} said
 * @returns {{ items: ReadingItem[], dropped: number }}
 */
export function checkReading(raw, input, said) {
  const list = /** @type {{ items?: unknown }} */ (raw ?? {}).items;
  if (!Array.isArray(list)) return { items: [], dropped: 0 };
  const already = new Set([...said.kept, ...said.discarded].map(normalise));

  /** @type {ReadingItem[]} */
  const items = [];
  let dropped = 0;
  for (const candidate of list) {
    const item = checkItem(candidate, input, already);
    if (item === null || items.length >= limits.coachItemsMax) dropped += 1;
    else items.push(item);
  }
  return { items, dropped };
}

/**
 * @param {unknown} candidate
 * @param {{ week: import('./prompt.js').ReadingWeek, refs: Map<string, import('./week.js').CitedRecord> }} input
 * @param {Set<string>} already
 * @returns {ReadingItem | null}
 */
function checkItem(candidate, input, already) {
  if (candidate === null || typeof candidate !== 'object') return null;
  const { kind, text, cites } = /** @type {Record<string, unknown>} */ (candidate);
  if (typeof kind !== 'string' || !INSIGHT_KINDS.includes(/** @type {any} */ (kind))) return null;
  if (typeof text !== 'string' || text.trim() === '' || text.trim().length > limits.insightTextMaxLength) return null;
  if (!Array.isArray(cites) || !cites.every((cite) => typeof cite === 'string')) return null;
  if (already.has(normalise(text))) return null;
  const item = { kind, text: text.trim(), cites: /** @type {string[]} */ ([...new Set(cites)]) };
  if (itemFaults(item, input.week).length > 0) return null;
  return {
    kind: /** @type {ReadingItem['kind']} */ (kind),
    text: item.text,
    cites: item.cites.map((ref) => /** @type {import('./week.js').CitedRecord} */ (input.refs.get(ref))),
  };
}

/** @param {string} text */
function normalise(text) {
  return text.trim().toLowerCase();
}
