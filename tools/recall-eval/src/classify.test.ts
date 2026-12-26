import { Tool } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { classifyFailures, summarizeClassification } from './classify';
import { FailureCause } from './constants';
import type { Score } from './types/classify.types';
import type { GoldEntry } from './types/questions.types';
import type { TraceEntry } from './types/trace-log.types';

const GOLD: GoldEntry[] = [
  { id: 'Q1', goldSourceIds: ['gold-1'], unmapped: [] },
  { id: 'Q2', goldSourceIds: ['gold-2'], unmapped: [] },
  { id: 'Q3', goldSourceIds: ['gold-3'], unmapped: [] },
  { id: 'Q4', goldSourceIds: ['gold-4'], unmapped: [] },
  { id: 'Q5', goldSourceIds: ['gold-5'], unmapped: [] },
  { id: 'Q6', goldSourceIds: [], unmapped: [] },
  { id: 'Q7', goldSourceIds: ['gold-7'], unmapped: [] },
];

const TEXTS = new Map([
  ['gold-1', 'Marta signed the mortgage'],
  ['gold-2', 'Paulo booked the hotel'],
  ['gold-3', 'The garden needs soil'],
  ['gold-4', 'The garden needs plants'],
  ['gold-5', 'Nothing here'],
  ['gold-7', 'Something else'],
]);

function score({ id, arm = 'akasha', value = 1 }: { id: string; arm?: string; value?: number }): Score {
  return { id, arm, score: value, category: id === 'Q1' || id === 'Q2' ? 'fact_lookup' : 'time_change' };
}

function call({
  question,
  tool,
  args,
  sourceIds,
  at,
}: {
  question: string;
  tool: string;
  args: Record<string, unknown>;
  sourceIds: string[];
  at: string;
}): TraceEntry {
  return { at, agent: 'worker', question, tool, args, sourceIds, bytes: 10, milliseconds: 5, status: 200 };
}

const TRACE: TraceEntry[] = [
  call({
    question: 'Q1',
    tool: Tool.Search,
    args: { terms: ['mortgage'] },
    sourceIds: ['other', 'gold-1'],
    at: '2026-12-17T10:00:00.000Z',
  }),
  call({
    question: 'Q1',
    tool: Tool.Search,
    args: { terms: ['mortgage'] },
    sourceIds: ['other', 'gold-1'],
    at: '2026-12-17T10:00:30.000Z',
  }),
  call({ question: 'Q2', tool: Tool.Search, args: { terms: ['hotel'] }, sourceIds: ['x', 'y', 'z'], at: '2026-12-17T10:01:00.000Z' }),
  call({ question: 'Q2', tool: Tool.ReadSource, args: { sourceId: 'gold-2' }, sourceIds: ['gold-2'], at: '2026-12-17T10:01:10.000Z' }),
  call({
    question: 'Q3',
    tool: Tool.Search,
    args: { terms: ['garden', 'soil'] },
    sourceIds: [...Array.from({ length: 14 }, (_, index) => `filler-${index}`), 'gold-3'],
    at: '2026-12-17T10:02:00.000Z',
  }),
  call({ question: 'Q4', tool: Tool.Search, args: { terms: ['garden', 'plants'] }, sourceIds: ['other'], at: '2026-12-17T10:03:00.000Z' }),
  call({ question: 'Q5', tool: Tool.Search, args: { terms: ['spaceship'] }, sourceIds: [], at: '2026-12-17T10:04:00.000Z' }),
  call({ question: 'Q6', tool: Tool.Search, args: { terms: ['car'] }, sourceIds: [], at: '2026-12-17T10:05:00.000Z' }),
];

function classify({ scores, includeQueries = false }: { scores: Score[]; includeQueries?: boolean }) {
  return classifyFailures({
    scores,
    gold: GOLD,
    trace: TRACE,
    goldTexts: TEXTS,
    arm: 'akasha',
    passingScore: 2,
    shownRankCutoff: 10,
    includeQueries,
  });
}

function causeOf({ id }: { id: string }): FailureCause | undefined {
  return classify({ scores: [score({ id })] })[0]?.cause;
}

describe('failure classification', () => {
  it('calls it reading when the gold source was in the first results', () => {
    expect(causeOf({ id: 'Q1' })).toBe(FailureCause.Reading);
  });

  it('calls it reading when the agent opened the gold source', () => {
    expect(causeOf({ id: 'Q2' })).toBe(FailureCause.Reading);
  });

  it('calls it rank when the gold source came back only below the cut-off', () => {
    const [classified] = classify({ scores: [score({ id: 'Q3' })] });
    expect(classified).toMatchObject({ cause: FailureCause.Rank, goldRank: 15, opened: false });
  });

  it('calls it index when a query held only words of the gold text and still missed it', () => {
    const [classified] = classify({ scores: [score({ id: 'Q4' })] });
    expect(classified).toMatchObject({ cause: FailureCause.Index, goldRank: null, queriesTried: 1, queriesFullyInGoldText: 1 });
  });

  it('calls it query when no query used only words of the gold text', () => {
    expect(causeOf({ id: 'Q5' })).toBe(FailureCause.Query);
  });

  it('calls it no gold when the question has no gold source and no trace when nothing was logged', () => {
    expect(causeOf({ id: 'Q6' })).toBe(FailureCause.NoGold);
    expect(causeOf({ id: 'Q7' })).toBe(FailureCause.NoTrace);
  });

  it('keeps only failed questions of the answered arm', () => {
    const classified = classify({
      scores: [score({ id: 'Q1', value: 2 }), score({ id: 'Q2', arm: 'baseline' }), score({ id: 'Q3', value: 0 })],
    });
    expect(classified.map((item) => item.id)).toEqual(['Q3']);
  });

  it('counts calls and measures the wall time from the first to the last call', () => {
    const [classified] = classify({ scores: [score({ id: 'Q2' })] });
    expect(classified).toMatchObject({ calls: 2, searches: 1, reads: 1, wallSeconds: 10 });
    const [twoSearches] = classify({ scores: [score({ id: 'Q1' })] });
    expect(twoSearches).toMatchObject({ calls: 2, wallSeconds: 30 });
  });

  it('shows the queries only when asked', () => {
    expect(classify({ scores: [score({ id: 'Q4' })] })[0]).not.toHaveProperty('queries');
    expect(classify({ scores: [score({ id: 'Q4' })], includeQueries: true })[0]?.queries).toEqual([['garden', 'plants']]);
  });

  it('reads the queries of the other search shapes', () => {
    const entries: TraceEntry[] = [
      call({ question: 'Q5', tool: Tool.Search, args: { query: 'Nothing here' }, sourceIds: [], at: '2026-12-17T10:04:00.000Z' }),
      call({ question: 'Q5', tool: Tool.Search, args: { queries: ['nothing', ['here']] }, sourceIds: [], at: '2026-12-17T10:04:05.000Z' }),
    ];
    const [classified] = classifyFailures({
      scores: [score({ id: 'Q5' })],
      gold: GOLD,
      trace: entries,
      goldTexts: TEXTS,
      arm: 'akasha',
      passingScore: 2,
      shownRankCutoff: 10,
      includeQueries: true,
    });
    expect(classified?.queries).toEqual([['nothing', 'here'], ['nothing'], ['here']]);
    expect(classified?.cause).toBe(FailureCause.Index);
  });

  it('fails loudly for a question with no gold entry or a gold source with no text', () => {
    expect(() => classify({ scores: [score({ id: 'Q99' })] })).toThrow('no gold entry');
    expect(() =>
      classifyFailures({
        scores: [score({ id: 'Q1' })],
        gold: GOLD,
        trace: TRACE,
        goldTexts: new Map(),
        arm: 'akasha',
        passingScore: 2,
        shownRankCutoff: 10,
        includeQueries: false,
      }),
    ).toThrow('No text for gold source');
  });

  it('summarises causes per category with the mean calls and wall time', () => {
    const classified = classify({ scores: ['Q1', 'Q2', 'Q3', 'Q4', 'Q5'].map((id) => score({ id })) });
    expect(summarizeClassification({ classified })).toEqual({
      failed: 5,
      byCause: { READING: 2, RANK: 1, INDEX: 1, QUERY: 1 },
      byCategory: { fact_lookup: { READING: 2 }, time_change: { RANK: 1, INDEX: 1, QUERY: 1 } },
      meanCalls: 1.4,
      meanWallSeconds: 8,
    });
  });
});
