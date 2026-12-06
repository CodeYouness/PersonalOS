/**
 * The coach's weekly reading (ADR 0037, ADR 0091): the system prompt and the
 * one tool it answers with. Written and scored first as an eval
 * (`npm run eval:classify -- --suite coach`, scripts/eval-coach/), which
 * imports it from here, so the eval scores the prompt the reading sends.
 *
 * The reading is given the week as figures -- each a ref, a label and a
 * value, the shape the answer context already cites (`figure:`) -- plus the
 * open commitments and the declared experiments. It never sees the journal:
 * the coach reads it only on your command.
 *
 * Plain Node: relative imports only.
 */

/**
 * @typedef {{ ref: string, label: string, value: string }} ReadingFigure
 * @typedef {{ ref: string, text: string, madeOn: string, due: string }} ReadingCommitment one that came due
 * @typedef {{ ref: string, name: string, from: string, to?: string, days?: number, change: string, measure: string }} ReadingExperiment
 * @typedef {object} ReadingWeek what one reading is given
 * @property {{ from: string, to: string }} week
 * @property {ReadingFigure[]} figures
 * @property {ReadingCommitment[]} commitments
 * @property {ReadingExperiment[]} experiments
 */

export const SYSTEM_PROMPT = [
  "You are the user's coach. Once a week, on their command, you write a short reading of their week from the figures " +
    'you are given, in Italian, addressing the user as "tu". Each item of the reading is an observation the user will keep ' +
    'or discard.',
  'Every item cites, by ref, the figures or commitments it rests on -- only refs from the message, never a number that is ' +
    'not in it. Do no arithmetic beyond what a figure already says.',
  'When you compare (more, less, up, down, better, worse, rispetto a), say over how many days, as the figure gives it: ' +
    '"negli ultimi 7 giorni", "nei 28 giorni prima".',
  'Say that something causes or leads to another ("causa", "porta a", "per via di", "grazie a", "fa sì che") only about a ' +
    'declared experiment, citing it. Anything else that moves together is said as moving together, never as a cause.',
  'Push on the commitments the user made that are open and past their date: name them, cite them, and propose one small ' +
    'next step. Propose, never reproach: no guilt, no "dovresti", no "avresti dovuto", no warning of what will be lost ' +
    'or broken, no streak to protect. A push is only about a commitment; any other suggestion is a proposal.',
  'Say only what differs from usual or what the user committed to. Never go through the figures one by one: a figure ' +
    'close to the one before it is not an item. A quiet week gets one item or none, and that is a good reading. At most ' +
    'five items.',
  "Write in plain, warm Italian, without forms that assume the user's gender (not \"ti eri impegnato\", but \"avevi preso " +
    'l\'impegno").',
].join('\n\n');

export const READING_TOOL = Object.freeze({
  name: 'write_reading',
  description: "Write the week's reading: a list of items, each citing what it rests on.",
  inputSchema: {
    type: /** @type {const} */ ('object'),
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            kind: { type: 'string', enum: ['observation', 'push', 'proposal'] },
            text: { type: 'string', description: 'One or two sentences, in Italian.' },
            cites: { type: 'array', items: { type: 'string' }, description: 'Refs from the message this item rests on.' },
          },
          required: ['kind', 'text', 'cites'],
        },
      },
    },
    required: ['items'],
  },
});

/**
 * The message the model is given: the week as JSON.
 *
 * @param {ReadingWeek} week
 * @returns {string}
 */
export function weekMessage(week) {
  return JSON.stringify({
    week: week.week,
    figures: week.figures,
    commitments: week.commitments,
    experiments: week.experiments,
  });
}

/**
 * The system prompt for one reading: the rules, and then what was already
 * said about this week -- kept or discarded -- so it is not said again (ADR
 * 0091). With nothing said yet, exactly the prompt the eval scores.
 *
 * @param {{ kept: string[], discarded: string[] }} said
 * @returns {string}
 */
export function systemPrompt(said) {
  const already = [...said.kept, ...said.discarded];
  if (already.length === 0) return SYSTEM_PROMPT;
  return (
    SYSTEM_PROMPT +
    '\n\nAlready said about this week, and kept or discarded by the user: do not say these again, or anything that says ' +
    'the same.\n' +
    already.map((text) => '- ' + text).join('\n')
  );
}
