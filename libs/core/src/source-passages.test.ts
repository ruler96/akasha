import { describe, expect, it } from 'vitest';
import {
  SOURCE_MATCH_MAP_MAX_ENTRIES,
  SOURCE_PASSAGE_CONTEXT_CHARACTERS,
  SOURCE_PASSAGE_LINE_SLACK_CHARACTERS,
  SOURCE_PASSAGE_MAX_CHARACTERS,
  TERMS_MAX_COUNT,
} from './constants';
import { readingTerms, selectPassages } from './source-passages';

const BUDGET_BYTES = 100_000;
const FAR = SOURCE_PASSAGE_CONTEXT_CHARACTERS * 10;

function linesOf({ count, width = 40 }: { count: number; width?: number }): string {
  return Array.from({ length: count }, (_, index) => `${index}`.padEnd(width, 'x')).join('\n');
}

function withNeedleAt({ text, offset, needle = 'needle' }: { text: string; offset: number; needle?: string }): string {
  return `${text.slice(0, offset)} ${needle} ${text.slice(offset + needle.length + 2)}`;
}

function firstOf<Item>({ items }: { items: Item[] }): Item {
  const [first] = items;
  if (first === undefined) throw new Error('Expected at least one item');
  return first;
}

describe('reading terms', () => {
  it('splits a string into content terms without linking words, accents or repeats', () => {
    expect(readingTerms({ query: 'Quando foi a Reunião da reunião com Marta?' })).toEqual(['reuniao', 'marta']);
  });

  it('takes terms given as a list', () => {
    expect(readingTerms({ query: ['Budget Q3', 'Marta'] })).toEqual(['budget', 'q3', 'marta']);
  });

  it('refuses more distinct terms than the term limit allows', () => {
    const query = Array.from({ length: TERMS_MAX_COUNT + 1 }, (_, index) => `word${index}`).join(' ');
    expect(() => readingTerms({ query })).toThrow(`Provide at most ${TERMS_MAX_COUNT} distinct terms`);
  });

  it('refuses a query without any content term', () => {
    expect(() => readingTerms({ query: 'a de o' })).toThrow('Provide at least one term with letters or numbers');
  });
});

describe('passages of a source', () => {
  it('surrounds a match with the lines around it, cut at line boundaries, with its offset', () => {
    const text = linesOf({ count: 100 });
    const offset = 50 * 41;
    const { passages, matchCount } = selectPassages({ text: withNeedleAt({ text, offset }), terms: ['needle'], budgetBytes: BUDGET_BYTES });
    const passage = firstOf({ items: passages });
    expect(matchCount).toBe(1);
    expect(passages).toHaveLength(1);
    expect(passage.offset).toBeLessThanOrEqual(offset - SOURCE_PASSAGE_CONTEXT_CHARACTERS + SOURCE_PASSAGE_LINE_SLACK_CHARACTERS);
    expect(passage.offset + passage.text.length).toBeGreaterThanOrEqual(offset + SOURCE_PASSAGE_CONTEXT_CHARACTERS);
    expect(passage.text).toContain('needle');
    expect(text[passage.offset - 1]).toBe('\n');
    expect(text[passage.offset + passage.text.length]).toBe('\n');
  });

  it('matches without accents or case and as a prefix from the prefix minimum on', () => {
    const text = 'Primeira linha\nA Reunião de Orçamento foi adiada\nÚltima linha';
    const exact = selectPassages({ text, terms: ['reuniao'], budgetBytes: BUDGET_BYTES });
    const prefix = selectPassages({ text, terms: ['orcam'], budgetBytes: BUDGET_BYTES });
    const shortPrefix = selectPassages({ text, terms: ['ult'], budgetBytes: BUDGET_BYTES });
    expect(exact.matchCount).toBe(1);
    expect(prefix.matchCount).toBe(1);
    expect(shortPrefix.matchCount).toBe(0);
  });

  it('stays inside the text at the start and at the end', () => {
    const text = linesOf({ count: 100 });
    const bounded = withNeedleAt({ text: withNeedleAt({ text, offset: 0 }), offset: text.length - 8 });
    const { passages } = selectPassages({ text: bounded, terms: ['needle'], budgetBytes: BUDGET_BYTES });
    expect(firstOf({ items: passages }).offset).toBe(0);
    expect(firstOf({ items: [...passages].reverse() }).text).toMatch(/needle $/);
  });

  it('cuts a very long line at the bound instead of taking the whole document', () => {
    const text = withNeedleAt({ text: 'x'.repeat(FAR * 5), offset: FAR * 2 });
    const { passages } = selectPassages({ text, terms: ['needle'], budgetBytes: BUDGET_BYTES });
    expect(firstOf({ items: passages }).text.length).toBe(SOURCE_PASSAGE_CONTEXT_CHARACTERS * 2 + 'needle'.length);
  });

  it('merges overlapping windows into one passage and orders the passages by position', () => {
    const text = linesOf({ count: 300 });
    const matched = [9000, 9100, 2000].reduce((current, offset) => withNeedleAt({ text: current, offset }), text);
    const { passages, matchCount } = selectPassages({ text: matched, terms: ['needle'], budgetBytes: BUDGET_BYTES });
    expect(matchCount).toBe(3);
    expect(passages).toHaveLength(2);
    expect(passages.map((passage) => passage.offset)).toEqual([...passages.map((passage) => passage.offset)].sort((a, b) => a - b));
    expect(passages[1]?.text.match(/needle/g)).toHaveLength(2);
  });

  it('never lets a merged passage grow past the bound, and never repeats a character', () => {
    const text = linesOf({ count: 400 });
    const dense = Array.from({ length: 80 }, (_, index) => index * 100).reduce(
      (current, offset) => withNeedleAt({ text: current, offset }),
      text,
    );
    const { passages } = selectPassages({ text: dense, terms: ['needle'], budgetBytes: BUDGET_BYTES });
    expect(passages.length).toBeGreaterThan(1);
    expect(
      passages.every((passage) => passage.text.length <= SOURCE_PASSAGE_MAX_CHARACTERS + SOURCE_PASSAGE_LINE_SLACK_CHARACTERS * 2),
    ).toBe(true);
    const edges = passages.flatMap((passage) => [passage.offset, passage.offset + passage.text.length]);
    expect(edges).toEqual([...edges].sort((left, right) => left - right));
  });

  it('prefers the passages that hold more distinct terms when the budget is short, and maps the matches left out', () => {
    const text = linesOf({ count: 400 });
    const marked = withNeedleAt({ text: withNeedleAt({ text, offset: 12_000, needle: 'alpha' }), offset: 12_010, needle: 'beta' });
    const withLonely = withNeedleAt({ text: marked, offset: 1000, needle: 'alpha' });
    const budgetBytes = SOURCE_PASSAGE_CONTEXT_CHARACTERS * 3;
    const { passages, passagesLeftOut, otherMatchOffsets } = selectPassages({ text: withLonely, terms: ['alpha', 'beta'], budgetBytes });
    expect(passages).toHaveLength(1);
    expect(firstOf({ items: passages }).text).toContain('beta');
    expect(passagesLeftOut).toBe(1);
    expect(otherMatchOffsets).toEqual([1001]);
  });

  it('measures the budget in bytes', () => {
    const text = `${'é'.repeat(SOURCE_PASSAGE_CONTEXT_CHARACTERS)} needle ${'é'.repeat(SOURCE_PASSAGE_CONTEXT_CHARACTERS)}`;
    const fits = selectPassages({ text, terms: ['needle'], budgetBytes: text.length * 2 });
    const short = selectPassages({ text, terms: ['needle'], budgetBytes: text.length });
    expect(fits.passages).toHaveLength(1);
    expect(short.passages).toEqual([]);
    expect(short.otherMatchOffsets).toEqual([SOURCE_PASSAGE_CONTEXT_CHARACTERS + 1]);
  });

  it('caps the map of other matches', () => {
    const text = linesOf({ count: 2000 });
    const many = Array.from({ length: SOURCE_MATCH_MAP_MAX_ENTRIES * 2 }, (_, index) => index * 600).reduce(
      (current, offset) => withNeedleAt({ text: current, offset }),
      text,
    );
    const { otherMatchOffsets, matchCount } = selectPassages({ text: many, terms: ['needle'], budgetBytes: 1 });
    expect(matchCount).toBe(SOURCE_MATCH_MAP_MAX_ENTRIES * 2);
    expect(otherMatchOffsets).toHaveLength(SOURCE_MATCH_MAP_MAX_ENTRIES);
  });

  it('returns nothing for a text without a match', () => {
    expect(selectPassages({ text: 'nothing here', terms: ['needle'], budgetBytes: BUDGET_BYTES })).toEqual({
      matchCount: 0,
      passages: [],
      passagesLeftOut: 0,
      otherMatchOffsets: [],
    });
  });
});
