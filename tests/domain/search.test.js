import { describe, expect, it } from 'vitest';

import { compareHits, ftsQuery, matchesTerms, parseQuery, searchableText, snippet } from '@/lib/domain/search.js';

describe('parseQuery', () => {
  it('reads words, lowercased and without accents, each once', () => {
    expect(parseQuery('Caffè, CAFFE e  più')).toEqual(['caffe', 'e', 'piu']);
  });

  it('reads nothing from punctuation or a non-string', () => {
    expect(parseQuery(' "?! ')).toEqual([]);
    expect(parseQuery(undefined)).toEqual([]);
  });

  it('keeps at most eight words', () => {
    expect(parseQuery('a b c d e f g h i j')).toHaveLength(8);
  });
});

describe('matchesTerms', () => {
  it('needs every term at the start of some word', () => {
    expect(matchesTerms('Caffè e cornetto', ['corn', 'caf'])).toBe(true);
    expect(matchesTerms('Caffè e cornetto', ['etto'])).toBe(false);
    expect(matchesTerms('anything', [])).toBe(false);
  });
});

describe('ftsQuery', () => {
  it('quotes each term as a required prefix', () => {
    expect(ftsQuery(['caffe', 'corn'])).toBe('"caffe"* "corn"*');
  });
});

describe('searchableText', () => {
  it('joins what a review says and leaves empty answers out', () => {
    const review = { answers: { worked: 'Sleep', heldBack: '', change: 'Less phone' }, lever: 'Walk' };
    expect(searchableText('reviews', review)).toBe('Sleep — Less phone — Walk');
  });
});

describe('compareHits', () => {
  it('puts the newest day first, then kind order, then id', () => {
    const hits = [
      { kind: /** @type {const} */ ('tasks'), id: 'b', day: '2026-01-02', text: '' },
      { kind: /** @type {const} */ ('journal'), id: 'c', day: '2026-01-02', text: '' },
      { kind: /** @type {const} */ ('journal'), id: 'a', day: '2026-01-03', text: '' },
      { kind: /** @type {const} */ ('people'), id: 'd', day: null, text: '' },
    ];
    expect(hits.sort(compareHits).map((hit) => hit.id)).toEqual(['a', 'c', 'b', 'd']);
  });
});

describe('snippet', () => {
  it('marks every word a term begins, accents kept as written', () => {
    expect(snippet('Caffè e cornetto', ['caf', 'corn'])).toEqual([
      { text: 'Caffè', match: true },
      { text: ' e ', match: false },
      { text: 'cornetto', match: true },
    ]);
  });

  it('starts near the first match in a long text, with an ellipsis each side', () => {
    const long = 'parola '.repeat(80) + 'zebra ' + 'parola '.repeat(80);
    const pieces = snippet(long, ['zebra']);
    expect(pieces[0]).toEqual({ text: '…', match: false });
    expect(pieces.at(-1)).toEqual({ text: '…', match: false });
    expect(pieces.filter((piece) => piece.match).map((piece) => piece.text)).toEqual(['zebra']);
    expect(pieces.map((piece) => piece.text).join('').length).toBeLessThanOrEqual(230);
  });
});
