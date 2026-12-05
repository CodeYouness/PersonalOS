/**
 * A first draft of the coach's weekly reading (ADR 0037, roadmap stage 6),
 * kept with its eval until stage 6 builds the coach: the system prompt and
 * the one tool it answers with. Stage 6 starts from here and moves it under
 * lib/ once it is used.
 *
 * The reading is given the week as figures -- each a ref, a label and a
 * value, the shape the answer context already cites (`figure:`) -- plus the
 * open commitments and the declared experiments. It never sees the journal:
 * the coach reads it only on your command.
 *
 * Plain Node, like everything under scripts/: relative imports only.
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
 * @param {import('./cases.js').Week} week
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
