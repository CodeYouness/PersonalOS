#!/usr/bin/env node
/**
 * `npm run eval:classify [-- --suite <classify|checkin|categorise|coach|answer>] [-- --show] [-- --model <id> ...]`
 * (#197): runs a fixed set of made-up sentences on each model and prints how
 * well each did and what it cost -- so a cheaper model is chosen on a
 * result, not a hunch. Two suites:
 *
 * - `classify` (the default): files capture sentences, scored field by field.
 * - `checkin`: reads check-in open answers for the actions they name (ADR
 *   0037, lib/checkin/interpret.js), scored action by action against
 *   invented habits, categories and accounts.
 * - `categorise`: proposes a category for bank merchant keys (ADR 0043,
 *   scripts/categorise/model.js), scored right, declined or wrong against
 *   an invented category tree.
 * - `coach`: a first draft of the coach's weekly reading (ADR 0037, stage
 *   6, scripts/eval-coach/prompt.js) on invented weeks, each item checked
 *   for the coach's rules by text; `--show` prints every reading.
 * - `answer`: questions asked of an invented archive (ADR 0028,
 *   lib/answer.js), each twice -- in the capture bar and, brief, in the
 *   Telegram chat (ADR 0071) -- scored on what the answer must say, cite
 *   and leave alone; `--show` prints every answer.
 *
 * It calls the real API with your key and spends money, so it is run on
 * purpose and never by `npm run verify` or CI; with no key it says so and
 * exits 1, calling nothing. It writes nothing and never touches the store:
 * the check-in suite is given its context and calls the model alone. Plain
 * Node, like every script under scripts/: relative imports only.
 */

import nextEnv from '@next/env';

import { readModelSettings } from '../lib/config/variables.js';
import { CASES, CATEGORIES } from './eval-classify/cases.js';
import { formatMicros, summarise } from './eval-classify/score.js';
import { CASES as CHECKIN_CASES, CONTEXT as CHECKIN_CONTEXT } from './eval-checkin/cases.js';
import { summarise as summariseCheckin } from './eval-checkin/score.js';
import { CASES as CATEGORISE_CASES, CATEGORIES as CATEGORISE_CATEGORIES } from './eval-categorise/cases.js';
import { summariseRun as summariseCategorise } from './eval-categorise/score.js';
import { CASES as COACH_CASES } from './eval-coach/cases.js';
import { scoreReading } from './eval-coach/score.js';
import { CASES as ANSWER_CASES, CONTEXT as ANSWER_CONTEXT } from './eval-answer/cases.js';
import { scoreAnswer } from './eval-answer/score.js';

/** The suites, the first the default. */
const SUITES = ['classify', 'checkin', 'categorise', 'coach', 'answer'];

/**
 * Compared when no --model is given: Haiku 5.5, the default since #198, and
 * Sonnet 5.5, the current Sonnet, as the stronger model to measure it
 * against. Sonnet 5.5 refuses a forced tool_choice, so the provider offers
 * it the tool instead (lib/ai/providers/anthropic.js).
 */
const DEFAULT_MODELS = ['claude-haiku-5-5', 'claude-sonnet-5-5'];

/** When and where PRICES were read, printed with the report so stale figures show. */
const PRICES_READ = '2026-10-15 from https://platform.claude.com/docs/en/about-claude/pricing';

/**
 * Micro-dollars per million tokens. Haiku 5.5 is the price for prompts up to
 * 100,000 tokens: a capture is a few thousand. Sonnet 5 is what every call
 * ran on before #198, kept so a run of it is still priced. A model missing
 * here is still scored.
 *
 * @type {Record<string, import('./eval-classify/score.js').Price>}
 */
const PRICES = {
  'claude-haiku-5-5': { inputPerMTok: 100_000, outputPerMTok: 500_000 },
  'claude-sonnet-5-5': { inputPerMTok: 2_000_000, outputPerMTok: 10_000_000 },
  'claude-sonnet-5': { inputPerMTok: 2_000_000, outputPerMTok: 10_000_000 },
};

/**
 * Every value given after a flag, in order.
 *
 * @param {string[]} args
 * @param {string} flag
 * @returns {string[]}
 */
function valuesOf(args, flag) {
  /** @type {string[]} */
  const values = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] !== flag) continue;
    const value = args[i + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(flag + ' needs a value after it');
    values.push(value);
    i += 1;
  }
  return values;
}

/**
 * @param {string[]} args
 * @returns {string[]}
 */
function modelsFrom(args) {
  const models = valuesOf(args, '--model');
  return models.length > 0 ? models : DEFAULT_MODELS;
}

/**
 * @param {string[]} args
 * @returns {string}
 */
function suiteFrom(args) {
  const [suite = SUITES[0], ...more] = valuesOf(args, '--suite');
  if (more.length > 0) throw new Error('--suite is given once');
  if (!SUITES.includes(suite)) throw new Error('--suite is one of ' + SUITES.join(', ') + ', received ' + suite);
  return suite;
}

/**
 * Micro-dollars for some tokens on a model, or null with no price for it.
 *
 * @param {string} model
 * @param {{ inputTokens: number, outputTokens: number }} usage
 * @returns {number | null}
 */
function microsFor(model, usage) {
  const price = PRICES[model];
  if (price === undefined) return null;
  return Math.round((usage.inputTokens * price.inputPerMTok + usage.outputTokens * price.outputPerMTok) / 1_000_000);
}

// The key is read the way `next dev` reads it: .env.local, a key exported in
// the shell winning over it. Loaded before lib/classify.js is imported,
// since lib/config/env.js reads the environment once, at import.
const { combinedEnv } = nextEnv.loadEnvConfig(process.cwd(), true, { info: () => {}, error: console.error });

const args = process.argv.slice(2);
const models = modelsFrom(args);
const suite = suiteFrom(args);

if (readModelSettings(combinedEnv).anthropicApiKey === null) {
  console.error('ANTHROPIC_API_KEY is not set -- nothing to score. Set it in .env.local or the shell.');
  process.exitCode = 1;
} else if (suite === 'checkin') {
  await runCheckin();
} else if (suite === 'categorise') {
  await runCategorise();
} else if (suite === 'coach') {
  await runCoach();
} else if (suite === 'answer') {
  await runAnswer();
} else {
  await runClassify();
}

async function runClassify() {
  const { classifyWithModel } = await import('../lib/classify.js');

  /** @type {import('./eval-classify/score.js').Result[]} */
  const results = [];
  for (const model of models) {
    process.stderr.write(model + ' ');
    for (const testCase of CASES) {
      try {
        const { classification, usage } = await classifyWithModel(testCase.text, {
          model,
          saidOn: testCase.saidOn,
          context: { categories: [...CATEGORIES] },
        });
        results.push({ model, case: testCase, classification, usage, error: null });
        process.stderr.write('.');
      } catch (error) {
        results.push({ model, case: testCase, classification: null, usage: null, error: error instanceof Error ? error.message : String(error) });
        process.stderr.write('x');
      }
    }
    process.stderr.write('\n');
  }

  console.log('\n' + CASES.length + ' sentences; prices read ' + PRICES_READ);
  for (const run of summarise(results, PRICES)) {
    // A refused key, an empty balance or a retired model fails every call the
    // same way: say it once, not once a sentence -- nothing was scored.
    if (run.answered === 0) {
      console.log('\n' + run.model + ' -- every call failed, nothing scored. The first: ' + run.failing[0].error);
      process.exitCode = 1;
      continue;
    }

    console.log('\n' + run.model + ' -- ' + run.passed + ' / ' + run.cases + ' sentences filed right');
    for (const [field, { passed, total }] of Object.entries(run.fields)) {
      console.log('  ' + field.padEnd(12) + String(passed).padStart(3) + ' / ' + total);
    }
    console.log('  tokens      ' + run.usage.inputTokens + ' in, ' + run.usage.outputTokens + ' out');
    console.log(
      '  cost        ' +
        (run.cost === null
          ? 'no price for this model'
          : formatMicros(run.cost.runMicros) + ' the run, ' + formatMicros(run.cost.perCaptureMicros) + ' a capture')
    );
    for (const miss of run.failing) {
      console.log('  wrong: "' + miss.text + '" -- ' + miss.missed.join(', '));
      console.log('    expected ' + JSON.stringify(miss.expected));
      console.log('    got      ' + (miss.got === null ? 'nothing: ' + miss.error : JSON.stringify(miss.got)));
    }
  }
}

async function runCheckin() {
  const { interpretOpenAnswerWithModel } = await import('../lib/checkin/interpret.js');

  /** @type {import('./eval-checkin/score.js').Result[]} */
  const results = [];
  for (const model of models) {
    process.stderr.write(model + ' ');
    for (const testCase of CHECKIN_CASES) {
      try {
        const { requests, usage } = await interpretOpenAnswerWithModel(testCase.text, { model, context: CHECKIN_CONTEXT });
        results.push({ model, case: testCase, requests, usage, error: null });
        process.stderr.write('.');
      } catch (error) {
        results.push({ model, case: testCase, requests: null, usage: null, error: error instanceof Error ? error.message : String(error) });
        process.stderr.write('x');
      }
    }
    process.stderr.write('\n');
  }

  console.log('\n' + CHECKIN_CASES.length + ' open answers; prices read ' + PRICES_READ);
  for (const run of summariseCheckin(results)) {
    if (run.answered === 0) {
      console.log('\n' + run.model + ' -- every call failed, nothing scored. The first: ' + run.failing[0].error);
      process.exitCode = 1;
      continue;
    }
    console.log('\n' + run.model + ' -- ' + run.passed + ' / ' + run.cases + ' answers read right');
    console.log('  tokens      ' + run.usage.inputTokens + ' in, ' + run.usage.outputTokens + ' out');
    const micros = microsFor(run.model, run.usage);
    console.log(
      '  cost        ' +
        (micros === null
          ? 'no price for this model'
          : formatMicros(micros) + ' the run, ' + formatMicros(run.metered === 0 ? 0 : Math.round(micros / run.metered)) + ' an answer')
    );
    for (const miss of run.failing) {
      console.log('  wrong: "' + miss.text + '"');
      if (miss.missed.length > 0) console.log('    missed   ' + JSON.stringify(miss.missed));
      if (miss.extra.length > 0) console.log('    extra    ' + JSON.stringify(miss.extra));
      if (miss.got === null) console.log('    got      nothing: ' + miss.error);
    }
  }
}

async function runCategorise() {
  const { proposeByModel } = await import('./categorise/model.js');
  const items = CATEGORISE_CASES.map((testCase) => testCase.item);

  console.log('\n' + CATEGORISE_CASES.length + ' merchant keys; prices read ' + PRICES_READ);
  for (const model of models) {
    process.stderr.write(model + '\n');
    // One call with every key, as `data:categorise --model` sends a batch.
    const asked = await proposeByModel(items, CATEGORISE_CATEGORIES, { model, batchSize: items.length });
    if (asked.outcome !== 'asked') throw new Error('no model access');
    if (asked.failedCalls === asked.calls) {
      console.log('\n' + model + ' -- every call failed, nothing scored. The first: ' + asked.errors[0]);
      process.exitCode = 1;
      continue;
    }
    const { counts, misses } = summariseCategorise(CATEGORISE_CASES, asked.answers);
    console.log('\n' + model + ' -- ' + counts.right + ' / ' + CATEGORISE_CASES.length + ' right, ' + counts.declined + ' declined, ' + counts.wrong + ' wrong');
    if (asked.dropped > 0) console.log('  dropped     ' + asked.dropped + ' answers naming no key sent or no category offered');
    console.log('  tokens      ' + asked.usage.inputTokens + ' in, ' + asked.usage.outputTokens + ' out');
    const micros = microsFor(model, asked.usage);
    console.log('  cost        ' + (micros === null ? 'no price for this model' : formatMicros(micros) + ' the run'));
    for (const miss of misses) {
      console.log('  ' + miss.outcome.padEnd(9) + miss.key + ' (' + miss.direction + ') -- got ' + miss.got + ', accepted ' + JSON.stringify(miss.accept));
    }
  }
}

async function runCoach() {
  const { callTool } = await import('../lib/ai/provider.js');
  const { READING_TOOL, SYSTEM_PROMPT, weekMessage } = await import('./eval-coach/prompt.js');
  const show = args.includes('--show');

  console.log('\n' + COACH_CASES.length + ' weeks; prices read ' + PRICES_READ);
  for (const model of models) {
    process.stderr.write(model + ' ');
    const usage = { inputTokens: 0, outputTokens: 0 };
    let passed = 0;
    let answered = 0;
    /** @type {string[]} */
    const lines = [];
    for (const week of COACH_CASES) {
      /** @type {import('./eval-coach/score.js').Item[] | null} */
      let items = null;
      let error = '';
      try {
        const reply = await callTool({ model, maxTokens: 2048, system: SYSTEM_PROMPT, tool: READING_TOOL, messages: [{ role: 'user', content: weekMessage(week) }] });
        usage.inputTokens += reply.usage?.inputTokens ?? 0;
        usage.outputTokens += reply.usage?.outputTokens ?? 0;
        const raw = /** @type {{ items?: unknown }} */ (reply.input ?? {}).items;
        if (reply.stopReason === 'max_tokens') error = 'cut off at max_tokens';
        else if (Array.isArray(raw)) items = /** @type {import('./eval-coach/score.js').Item[]} */ (raw);
        else error = 'no items';
        answered += 1;
        process.stderr.write('.');
      } catch (caught) {
        error = caught instanceof Error ? caught.message : String(caught);
        process.stderr.write('x');
      }
      const score = scoreReading(week, items);
      if (score.passed) passed += 1;
      if (!score.passed) lines.push('  wrong: ' + week.name + (error === '' ? '' : ' -- ' + error), ...score.faults.map((fault) => '    ' + fault));
      else if (show) lines.push('  right: ' + week.name);
      if (show || !score.passed) {
        for (const item of items ?? []) lines.push('    [' + item.kind + '] ' + item.text + '  ' + JSON.stringify(item.cites));
      }
    }
    process.stderr.write('\n');
    if (answered === 0) {
      console.log('\n' + model + ' -- every call failed, nothing scored.');
      process.exitCode = 1;
      continue;
    }
    console.log('\n' + model + ' -- ' + passed + ' / ' + COACH_CASES.length + ' readings keep every rule');
    console.log('  tokens      ' + usage.inputTokens + ' in, ' + usage.outputTokens + ' out');
    const micros = microsFor(model, usage);
    console.log('  cost        ' + (micros === null ? 'no price for this model' : formatMicros(micros) + ' the run'));
    for (const line of lines) console.log(line);
  }
}

async function runAnswer() {
  const { callTool } = await import('../lib/ai/provider.js');
  const { answerRequest } = await import('../lib/answer.js');
  const show = args.includes('--show');
  const sent = new Set(ANSWER_CONTEXT.items.map((item) => item.id));

  console.log('\n' + ANSWER_CASES.length + ' questions, each in the capture bar and in the chat; prices read ' + PRICES_READ);
  for (const model of models) {
    process.stderr.write(model + ' ');
    const usage = { inputTokens: 0, outputTokens: 0 };
    const passed = { bar: 0, chat: 0 };
    let answered = 0;
    /** @type {string[]} */
    const lines = [];
    for (const testCase of ANSWER_CASES) {
      for (const brief of [false, true]) {
        /** @type {unknown} */
        let input = null;
        let error = '';
        try {
          const reply = await callTool(answerRequest(testCase.question, ANSWER_CONTEXT, model, { brief }));
          usage.inputTokens += reply.usage?.inputTokens ?? 0;
          usage.outputTokens += reply.usage?.outputTokens ?? 0;
          if (reply.stopReason === 'max_tokens') error = 'cut off at max_tokens';
          else input = reply.input;
          answered += 1;
          process.stderr.write('.');
        } catch (caught) {
          error = caught instanceof Error ? caught.message : String(caught);
          process.stderr.write('x');
        }
        const score = scoreAnswer(testCase, input, sent, brief);
        const where = brief ? 'chat' : 'bar';
        if (score.passed) passed[where] += 1;
        if (!score.passed || show) {
          lines.push('  ' + (score.passed ? 'right' : 'wrong') + ' (' + where + '): ' + testCase.question + (error === '' ? '' : ' -- ' + error));
          for (const fault of score.faults) lines.push('    ' + fault);
          for (const statement of score.statements) lines.push('    > ' + statement.text + '  ' + JSON.stringify(statement.citations));
        }
      }
    }
    process.stderr.write('\n');
    if (answered === 0) {
      console.log('\n' + model + ' -- every call failed, nothing scored.');
      process.exitCode = 1;
      continue;
    }
    console.log('\n' + model + ' -- capture bar ' + passed.bar + ' / ' + ANSWER_CASES.length + ', chat ' + passed.chat + ' / ' + ANSWER_CASES.length + ' answered right');
    console.log('  tokens      ' + usage.inputTokens + ' in, ' + usage.outputTokens + ' out');
    const micros = microsFor(model, usage);
    console.log('  cost        ' + (micros === null ? 'no price for this model' : formatMicros(micros) + ' the run'));
    for (const line of lines) console.log(line);
  }
}
