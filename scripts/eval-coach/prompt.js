/**
 * The prompt the eval scores is the one the reading sends (ADR 0091): it
 * lives in lib/coach/prompt.js. Plain Node: relative imports only.
 */

export { READING_TOOL, SYSTEM_PROMPT, weekMessage } from '../../lib/coach/prompt.js';
