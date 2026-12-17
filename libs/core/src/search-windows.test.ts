import { describe, expect, it } from 'vitest';
import {
  SEARCH_WINDOW_BUDGET_BYTES,
  SEARCH_WINDOW_CONTEXT_CHARACTERS,
  SEARCH_WINDOW_LINE_SLACK_CHARACTERS,
  SEARCH_WINDOW_MAX_CHARACTERS,
  SEARCH_WINDOW_MAX_PER_SOURCE,
} from './constants';
import { SearchKind } from './graph-enums';
import type { SearchHit, SearchSource } from './search-sources';
import { budgetWindows, windowsOfSource, type WindowedSource } from './search-windows';

const FAR = SEARCH_WINDOW_CONTEXT_CHARACTERS * 10;

function excerptAt({ position, matchedQueries = ['needle'] }: { position: number; matchedQueries?: string[] }): SearchHit {
  return { kind: SearchKind.Excerpt, reference: position, snippet: '[needle]', position, isSuperseded: false, matchedQueries };
}

function firstOf<Item>({ items }: { items: Item[] }): Item {
  const [first] = items;
  if (first === undefined) throw new Error('Expected at least one item');
  return first;
}

function linesOf({ count, width = 40 }: { count: number; width?: number }): string {
  return Array.from({ length: count }, (_, index) => `${index}`.padEnd(width, 'x')).join('\n');
}

describe('windows of a source', () => {
  it('surrounds the evidence with the lines around it, cut at line boundaries', () => {
    const text = linesOf({ count: 100 });
    const position = 50 * 41;
    const { windows } = windowsOfSource({ text, hits: [excerptAt({ position })] });
    expect(windows).toHaveLength(1);
    const window = firstOf({ items: windows });
    expect(window.start).toBeLessThanOrEqual(position - SEARCH_WINDOW_CONTEXT_CHARACTERS + SEARCH_WINDOW_LINE_SLACK_CHARACTERS);
    expect(window.end).toBeGreaterThanOrEqual(position + SEARCH_WINDOW_CONTEXT_CHARACTERS);
    expect(window.text).toBe(text.slice(window.start, window.end));
    expect(text[window.start - 1]).toBe('\n');
    expect(text[window.end]).toBe('\n');
  });

  it('stays inside the text at the start and at the end', () => {
    const text = linesOf({ count: 100 });
    const { windows } = windowsOfSource({ text, hits: [excerptAt({ position: 0 }), excerptAt({ position: text.length + 50 })] });
    expect(firstOf({ items: windows }).start).toBe(0);
    expect(firstOf({ items: [...windows].reverse() }).end).toBe(text.length);
  });

  it('cuts a very long line at the bound instead of taking the whole document', () => {
    const text = 'x'.repeat(FAR * 5);
    const { windows } = windowsOfSource({ text, hits: [excerptAt({ position: FAR * 2 })] });
    expect(firstOf({ items: windows }).text.length).toBe(SEARCH_WINDOW_CONTEXT_CHARACTERS * 2);
  });

  it('merges windows that overlap and keeps every query that matched', () => {
    const text = linesOf({ count: 100 });
    const hits = [excerptAt({ position: 2000, matchedQueries: ['a'] }), excerptAt({ position: 2100, matchedQueries: ['b'] })];
    const { windows, leftOut } = windowsOfSource({ text, hits });
    expect(windows).toHaveLength(1);
    expect(firstOf({ items: windows }).matchedQueries).toEqual(['a', 'b']);
    expect(leftOut).toBe(0);
  });

  it('does not chain dense hits into one window of the whole document', () => {
    const text = linesOf({ count: 400 });
    const hits = Array.from({ length: 20 }, (_, index) => excerptAt({ position: index * 700 }));
    const { windows } = windowsOfSource({ text, hits });
    windows.forEach((window) => expect(window.text.length).toBeLessThanOrEqual(SEARCH_WINDOW_MAX_CHARACTERS));
    windows.reduce((previousEnd, window) => {
      expect(window.start).toBeGreaterThanOrEqual(previousEnd);
      return window.end;
    }, 0);
  });

  it('keeps the windows of the best hits, in text order, and counts the rest', () => {
    const text = linesOf({ count: 400 });
    const positions = [8000, 1000, 5000, 12000, 3000];
    const { windows, leftOut } = windowsOfSource({ text, hits: positions.map((position) => excerptAt({ position })) });
    expect(windows).toHaveLength(SEARCH_WINDOW_MAX_PER_SOURCE);
    expect(leftOut).toBe(positions.length - SEARCH_WINDOW_MAX_PER_SOURCE);
    expect(windows.map((window) => window.start)).toEqual([...windows.map((window) => window.start)].sort((left, right) => left - right));
    expect(windows.some((window) => window.start <= 8000 && window.end >= 8000)).toBe(true);
    expect(windows.some((window) => window.start <= 12000 && window.end >= 12000)).toBe(false);
  });

  it('ignores hits that are not excerpts with a position', () => {
    const titleHit: SearchHit = { ...excerptAt({ position: 0 }), kind: SearchKind.Title, position: null };
    expect(windowsOfSource({ text: linesOf({ count: 10 }), hits: [titleHit] })).toEqual({ windows: [], leftOut: 0 });
  });

  it('drops a window that is only whitespace', () => {
    expect(windowsOfSource({ text: '\n\n\n', hits: [excerptAt({ position: 1 })] }).windows).toEqual([]);
  });
});

function windowedSource({
  sourceId,
  windowCount,
  width,
  character = 'w',
}: {
  sourceId: string;
  windowCount: number;
  width: number;
  character?: string;
}): WindowedSource {
  const source: SearchSource = {
    sourceId,
    title: sourceId,
    box: 'career',
    originalDate: null,
    sourceDate: '2026-03-04',
    ingestedAt: '2026-12-01T00:00:00.000Z',
    score: 1,
    supersededBy: null,
    hits: [],
  };
  const windows = Array.from({ length: windowCount }, (_, index) => ({
    start: index * width,
    end: (index + 1) * width,
    text: character.repeat(width),
    matchedQueries: ['needle'],
  }));
  return { ...source, windows };
}

describe('byte budget of the windows', () => {
  it('keeps everything under the budget', () => {
    const sources = [windowedSource({ sourceId: 'a', windowCount: 2, width: 100 })];
    expect(budgetWindows({ sources })).toEqual({ sources, leftOut: 0 });
  });

  it('keeps the first window of every source before the second window of any', () => {
    const width = SEARCH_WINDOW_BUDGET_BYTES / 3;
    const sources = ['a', 'b', 'c'].map((sourceId) => windowedSource({ sourceId, windowCount: 3, width }));
    const budgeted = budgetWindows({ sources });
    expect(budgeted.sources.map((source) => source.windows.length)).toEqual([1, 1, 1]);
    expect(budgeted.leftOut).toBe(6);
  });

  it('drops a source whose windows were all left out and has no other hit', () => {
    const width = SEARCH_WINDOW_BUDGET_BYTES;
    const sources = ['a', 'b'].map((sourceId) => windowedSource({ sourceId, windowCount: 1, width }));
    const budgeted = budgetWindows({ sources });
    expect(budgeted.sources.map((source) => source.sourceId)).toEqual(['a']);
    expect(budgeted.leftOut).toBe(1);
  });

  it('counts bytes, not characters', () => {
    const heavy = windowedSource({ sourceId: 'a', windowCount: 1, width: SEARCH_WINDOW_BUDGET_BYTES / 2 + 1, character: 'ã' });
    expect(budgetWindows({ sources: [heavy] }).leftOut).toBe(1);
  });
});
