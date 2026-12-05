#!/usr/bin/env node
/**
 * `npm run journal:mirror`: brings `<DATA_DIR>/journal/` up to date with the
 * store by hand (ADR 0088) -- `npm run serve` keeps it current on its own.
 * It reads the store and writes only the mirror's files; safe beside `serve`.
 */

import { mirrorDirectory, mirrorJournal } from '../lib/journal-mirror.js';

const result = await mirrorJournal();
console.log(
  'journal mirrored to ' + mirrorDirectory() + ': ' + result.days + ' days, ' + result.written + ' written, ' + result.removed + ' removed'
);
