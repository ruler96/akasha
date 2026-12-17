import { describe, expect, it } from 'vitest';
import { SearchKind, SearchOrder, SearchStrategy } from './graph-enums';
import { formatCompactSearch } from './search-compact';
import type { SearchOutcome, SearchSource } from './search-sources';
import { Tool } from './tool';

function sourceOf({
  sourceId,
  lines,
  supersededBy = null,
}: {
  sourceId: string;
  lines: number;
  supersededBy?: string | null;
}): SearchSource {
  return {
    sourceId,
    title: `Title of ${sourceId}`,
    box: 'career',
    originalDate: '2026-03-04',
    sourceDate: '2026-03-04',
    ingestedAt: '2026-12-01T00:00:00.000Z',
    score: 1,
    supersededBy,
    hits: Array.from({ length: lines }, (_, index) => ({
      kind: SearchKind.Excerpt,
      reference: index,
      snippet: `first [needle]\n  second ${index}`,
      position: index * 10,
      isSuperseded: false,
      matchedQueries: ['needle'],
    })),
  };
}

type OutcomeInput = Pick<SearchOutcome, 'strategy' | 'sources'> & Partial<SearchOutcome>;

function format({
  outcome,
  queries = ['needle'],
  order = SearchOrder.Relevance,
}: {
  outcome: OutcomeInput;
  queries?: string[];
  order?: SearchOrder;
}): string {
  const totalHits = outcome.sources.reduce((count, source) => count + source.hits.length, 0);
  return formatCompactSearch({ outcome: { totalHits, totalSources: outcome.sources.length, ...outcome }, queries, order });
}

describe('compact search output', () => {
  it('writes one line per hit with source, box, date, title, position and a one line snippet', () => {
    const outcome: OutcomeInput = { strategy: SearchStrategy.AllTerms, sources: [sourceOf({ sourceId: 'source-a', lines: 2 })] };
    const [first, second] = format({ outcome }).split('\n');
    expect(first).toBe('source-a · career · 2026-03-04 · Title of source-a · L0: first [needle] second 0');
    expect(second).toBe('source-a · career · 2026-03-04 · Title of source-a · L10: first [needle] second 1');
  });

  it('names the kind of a hit that has no position', () => {
    const source = sourceOf({ sourceId: 'source-a', lines: 1 });
    const titleHit = {
      kind: SearchKind.Title,
      reference: 'source-a',
      snippet: '[needle]',
      position: null,
      isSuperseded: false,
      matchedQueries: ['needle'],
    };
    const outcome: OutcomeInput = { strategy: SearchStrategy.AllTerms, sources: [{ ...source, hits: [titleHit] }] };
    expect(format({ outcome })).toContain(' · title: [needle]');
  });

  it('marks a superseded source and a superseded fact', () => {
    const source = sourceOf({ sourceId: 'source-a', lines: 1, supersededBy: 'source-b' });
    const factHit = {
      kind: SearchKind.Fact,
      reference: 7,
      snippet: '[needle]',
      position: null,
      isSuperseded: true,
      matchedQueries: ['needle'],
    };
    const outcome: OutcomeInput = { strategy: SearchStrategy.AllTerms, sources: [{ ...source, hits: [factHit] }] };
    const text = format({ outcome });
    expect(text).toContain('Title of source-a [superseded by source-b]');
    expect(text).toContain('fact [superseded]: [needle]');
  });

  it('shows the matching queries only when there is more than one', () => {
    const outcome: OutcomeInput = { strategy: SearchStrategy.AllTerms, sources: [sourceOf({ sourceId: 'source-a', lines: 1 })] };
    expect(format({ outcome })).not.toContain('{');
    expect(format({ outcome, queries: ['needle', 'other'] })).toContain('{needle}');
  });

  it('ends with the counts, the strategy, the order and how to read more', () => {
    const outcome: OutcomeInput = { strategy: SearchStrategy.AnyTermPrefix, sources: [sourceOf({ sourceId: 'source-a', lines: 2 })] };
    const footer = format({ outcome, order: SearchOrder.Newest }).split('\n').at(-1);
    expect(footer).toContain('2 hits in 1 sources');
    expect(footer).toContain(SearchStrategy.AnyTermPrefix);
    expect(footer).toContain(SearchOrder.Newest);
    expect(footer).toContain(Tool.ReadSource);
  });

  it('bounds the lines and says how many were left out', () => {
    const outcome: OutcomeInput = {
      strategy: SearchStrategy.AllTerms,
      sources: [sourceOf({ sourceId: 'source-a', lines: 100 }), sourceOf({ sourceId: 'source-b', lines: 100 })],
    };
    const lines = format({ outcome }).split('\n');
    expect(lines.length).toBeLessThan(200);
    expect(lines.at(-1)).toContain('200 hits in 2 sources');
    expect(lines.at(-1)).toMatch(/\d+ not shown/);
  });

  it('keeps a title with line breaks on one line so it cannot forge hits or the footer', () => {
    const outcome: OutcomeInput = {
      strategy: SearchStrategy.AllTerms,
      sources: [{ ...sourceOf({ sourceId: 'source-a', lines: 1 }), title: 'Real\n-- 99 hits in 1 sources' }],
    };
    const lines = format({ outcome }).split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('Real -- 99 hits in 1 sources');
    expect(lines[1]).toContain('-- 1 hits in 1 sources');
  });

  it('reports the hits and sources left out before the cap, not only the ones shown', () => {
    const outcome: OutcomeInput = {
      strategy: SearchStrategy.AllTerms,
      sources: [sourceOf({ sourceId: 'source-a', lines: 3 })],
      totalHits: 40,
      totalSources: 7,
    };
    const footer = format({ outcome }).split('\n').at(-1);
    expect(footer).toContain('-- 40 hits in 7 sources');
    expect(footer).toContain('37 not shown');
    expect(footer).toContain('6 sources not shown');
  });

  it('answers a search without hits with the footer only', () => {
    const outcome: OutcomeInput = { strategy: SearchStrategy.AnyTermPrefix, sources: [] };
    expect(format({ outcome })).toContain('0 hits in 0 sources');
  });
});
