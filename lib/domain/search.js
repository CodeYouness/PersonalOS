/**
 * Full-text search, the domain half (ADR 0087): what each kind of record
 * says, how a query is read, and when a text matches. Both storages use it
 * -- the JSON file by scanning, SQLite to fill its index -- so a search
 * finds the same records whichever is active.
 *
 * A query is words. Each word must begin a word of the record, ignoring
 * case and accents: "caffe" finds "Caffè", "corn" finds "cornetto". Every
 * word must be there, in any order.
 *
 * Pure and plain Node.
 */

import { toDayKey } from './dates.js';

/**
 * The kinds of record a search reads, in the order results of the same day
 * are listed. Each is a collection of the document.
 *
 * @typedef {'journal' | 'memory' | 'captures' | 'tasks' | 'reviews' | 'goals' | 'appointments' | 'people'} SearchKind
 */

/** @type {readonly SearchKind[]} */
export const SEARCH_KINDS = Object.freeze(['journal', 'memory', 'captures', 'tasks', 'reviews', 'goals', 'appointments', 'people']);

/**
 * Bumped when what a kind says changes, so a stored index is rebuilt.
 */
export const SEARCH_INDEX_VERSION = 1;

/** The most words a query is read for; the rest are ignored. */
export const MAX_QUERY_TERMS = 8;

/**
 * One record found.
 *
 * @typedef {object} SearchHit
 * @property {SearchKind} kind
 * @property {string} id the record's id
 * @property {string | null} day the day the record belongs to, or null
 * @property {string} text what the record says, as searched
 */

/**
 * @param {string} value
 * @returns {string}
 */
function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * @param {unknown} instant
 * @returns {string | null}
 */
function dayOfInstant(instant) {
  if (typeof instant !== 'string') return null;
  const date = new Date(instant);
  return Number.isNaN(date.getTime()) ? null : toDayKey(date);
}

/**
 * What a record says, its words joined in reading order -- empty when it
 * says nothing worth finding.
 *
 * @param {SearchKind} kind
 * @param {any} record
 * @returns {string}
 */
export function searchableText(kind, record) {
  switch (kind) {
    case 'journal':
    case 'captures':
      return text(record.text);
    case 'memory':
      return text(record.content);
    case 'tasks':
    case 'appointments':
      return [text(record.title), text(record.note)].filter(Boolean).join(' — ');
    case 'goals':
      return text(record.name);
    case 'people':
      return [text(record.name), text(record.organization), text(record.note)].filter(Boolean).join(' — ');
    case 'reviews':
      return [text(record.answers?.worked), text(record.answers?.heldBack), text(record.answers?.change), text(record.lever)]
        .filter(Boolean)
        .join(' — ');
    default:
      return '';
  }
}

/**
 * The day a record belongs to: the day it was written for, or said, or made.
 *
 * @param {SearchKind} kind
 * @param {any} record
 * @returns {string | null}
 */
export function dayOfRecord(kind, record) {
  switch (kind) {
    case 'journal':
    case 'appointments':
      return typeof record.date === 'string' ? record.date : null;
    case 'reviews':
      return typeof record.from === 'string' ? record.from : null;
    case 'captures':
      return dayOfInstant(record.saidAt ?? record.createdAt);
    default:
      return dayOfInstant(record.createdAt);
  }
}

/**
 * Lowercase, accents taken off, so "Caffè" and "caffe" are one word.
 *
 * @param {string} value
 * @returns {string}
 */
export function normalise(value) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/**
 * The words of a text, as the SQLite tokenizer cuts them: runs of letters
 * and digits.
 *
 * @param {string} value
 * @returns {string[]}
 */
export function words(value) {
  return normalise(value).match(/[\p{L}\p{N}]+/gu) ?? [];
}

/**
 * The words of a query, each once, at most MAX_QUERY_TERMS. Empty when the
 * query has no word at all.
 *
 * @param {unknown} query
 * @returns {string[]}
 */
export function parseQuery(query) {
  if (typeof query !== 'string') return [];
  return [...new Set(words(query.slice(0, 500)))].slice(0, MAX_QUERY_TERMS);
}

/**
 * Whether every term begins some word of the text.
 *
 * @param {string} value
 * @param {readonly string[]} terms from parseQuery
 * @returns {boolean}
 */
export function matchesTerms(value, terms) {
  if (terms.length === 0) return false;
  const found = words(value);
  return terms.every((term) => found.some((word) => word.startsWith(term)));
}

/**
 * The FTS5 query for the terms: each a quoted prefix, all required.
 *
 * @param {readonly string[]} terms from parseQuery: letters and digits only
 * @returns {string}
 */
export function ftsQuery(terms) {
  return terms.map((term) => '"' + term.replaceAll('"', '""') + '"*').join(' ');
}

/**
 * Newest day first; records of the same day by kind, in SEARCH_KINDS order,
 * then by id so the order is the same on every storage.
 *
 * @param {SearchHit} a
 * @param {SearchHit} b
 * @returns {number}
 */
export function compareHits(a, b) {
  const dayA = a.day ?? '';
  const dayB = b.day ?? '';
  if (dayA !== dayB) return dayA < dayB ? 1 : -1;
  const kind = SEARCH_KINDS.indexOf(a.kind) - SEARCH_KINDS.indexOf(b.kind);
  if (kind !== 0) return kind;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** The characters a result shows of what its record says. */
export const SNIPPET_CHARS = 220;

/**
 * What a result shows: the text around its first match, cut at about
 * SNIPPET_CHARS, in pieces -- each word that a term begins marked, the
 * rest plain -- so a screen can mark them without parsing anything.
 *
 * @param {string} value the record's searchable text
 * @param {readonly string[]} terms from parseQuery
 * @returns {{ text: string, match: boolean }[]}
 */
export function snippet(value, terms) {
  /** @type {{ start: number, end: number }[]} */
  const marks = [];
  for (const found of value.matchAll(/[\p{L}\p{N}]+/gu)) {
    const word = normalise(found[0]);
    if (terms.some((term) => word.startsWith(term))) marks.push({ start: found.index, end: found.index + found[0].length });
  }
  const first = marks[0]?.start ?? 0;
  let from = first > SNIPPET_CHARS / 3 ? value.lastIndexOf(' ', first - Math.floor(SNIPPET_CHARS / 4)) + 1 : 0;
  if (from < 0) from = 0;
  let to = Math.min(value.length, from + SNIPPET_CHARS);
  if (to < value.length) {
    const space = value.lastIndexOf(' ', to);
    if (space > from) to = space;
  }
  /** @type {{ text: string, match: boolean }[]} */
  const pieces = [];
  let at = from;
  for (const mark of marks) {
    if (mark.end <= from || mark.start >= to) continue;
    if (mark.start > at) pieces.push({ text: value.slice(at, mark.start), match: false });
    pieces.push({ text: value.slice(Math.max(mark.start, at), Math.min(mark.end, to)), match: true });
    at = Math.min(mark.end, to);
  }
  if (at < to) pieces.push({ text: value.slice(at, to), match: false });
  if (from > 0) pieces.unshift({ text: '…', match: false });
  if (to < value.length) pieces.push({ text: '…', match: false });
  return pieces;
}
