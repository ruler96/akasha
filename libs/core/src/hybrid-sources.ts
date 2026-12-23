import type { BoxScope } from './boxes';
import { RECIPROCAL_RANK_FUSION_CONSTANT, VECTOR_LEG_FAILURE_LOG, VECTOR_LEG_TIME_BUDGET_MS } from './constants';
import { withProviderBudget } from './deadline';
import { reciprocalRankFusion } from './hybrid-search';
import type { Clock } from './clock';
import type { Pause } from './pause';
import { searchSources, type SearchOutcome } from './search-sources';
import type { Embedder } from './embedder';
import { vectorSourceIds, type SourceVectorCache } from './source-vectors';
import { VectorLegStatus, type SearchKind } from './graph-enums';
import type { LexicalIndex, SearchSource } from './lexical-index-port';
import type { VectorIndex } from './vector-index-port';
import type { Stopwatch } from './stopwatch';

export type SearchTimings = { lexicalMilliseconds: number; embeddingMilliseconds: number; vectorMilliseconds: number };

export type HybridSearchOutcome = SearchOutcome & { vectorLeg: VectorLegStatus; timings: SearchTimings };

type VectorLegOutcome = { status: VectorLegStatus; sourceIds: string[] };

export function vectorQueryOf({ question, terms }: { question: string | undefined; terms: string[] }): string {
  if (question === undefined) return terms.join(' ');
  return question;
}

function measuredEmbedder({
  embedder,
  embedding,
  stopwatch,
}: {
  embedder: Embedder;
  embedding: { milliseconds: number };
  stopwatch: Stopwatch;
}): Embedder {
  return {
    model: embedder.model,
    dimension: embedder.dimension,
    embed: async (input) => {
      const started = stopwatch.monotonicMilliseconds();
      const vectors = await embedder.embed(input);
      embedding.milliseconds += stopwatch.monotonicMilliseconds() - started;
      return vectors;
    },
  };
}

async function vectorLegOf({
  vectorIndex,
  boxScope,
  embedder,
  vectorQuery,
  limit,
  cache,
  budgetMilliseconds,
  clock,
  pause,
}: {
  vectorIndex: VectorIndex;
  boxScope: BoxScope;
  embedder: Embedder;
  vectorQuery: string;
  limit: number;
  cache: SourceVectorCache;
  budgetMilliseconds: number;
  clock: Clock;
  pause: Pause;
}): Promise<VectorLegOutcome> {
  try {
    const sourceIds = await withProviderBudget({
      work: vectorSourceIds({ vectorIndex, boxScope, embedder, query: vectorQuery, limit, cache, budgetMilliseconds, clock }),
      budgetMilliseconds,
      pause,
    });
    return { status: VectorLegStatus.Available, sourceIds };
  } catch (error) {
    console.error(VECTOR_LEG_FAILURE_LOG, error);
    return { status: VectorLegStatus.Unavailable, sourceIds: [] };
  }
}

export async function hybridSearchSources({
  lexicalIndex,
  vectorIndex,
  terms,
  vectorQuery,
  kind,
  boxScope,
  limit,
  embedder,
  cache,
  vectorBudgetMilliseconds = VECTOR_LEG_TIME_BUDGET_MS,
  clock,
  pause,
  stopwatch,
}: {
  lexicalIndex: LexicalIndex;
  vectorIndex: VectorIndex;
  terms: string[];
  vectorQuery: string;
  kind?: SearchKind;
  boxScope: BoxScope;
  limit: number;
  embedder: Embedder;
  cache: SourceVectorCache;
  vectorBudgetMilliseconds?: number;
  clock: Clock;
  pause: Pause;
  stopwatch: Stopwatch;
}): Promise<HybridSearchOutcome> {
  const lexicalStarted = stopwatch.monotonicMilliseconds();
  const outcome = await searchSources({ lexicalIndex, terms, kind, boxScope, limit });
  const lexicalMilliseconds = stopwatch.monotonicMilliseconds() - lexicalStarted;
  const lexicalIds = outcome.sources.map(({ sourceId }) => sourceId);
  const embedding = { milliseconds: 0 };
  const vectorStarted = stopwatch.monotonicMilliseconds();
  const vectorOutcome = await vectorLegOf({
    vectorIndex,
    boxScope,
    embedder: measuredEmbedder({ embedder, embedding, stopwatch }),
    vectorQuery,
    limit,
    cache,
    budgetMilliseconds: vectorBudgetMilliseconds,
    clock,
    pause,
  });
  const fusedIds = reciprocalRankFusion({ rankings: [lexicalIds, vectorOutcome.sourceIds], constant: RECIPROCAL_RANK_FUSION_CONSTANT })
    .map(({ id }) => id)
    .slice(0, limit);
  const lexicalById = new Map(outcome.sources.map((source) => [source.sourceId, source]));
  const missingIds = fusedIds.filter((sourceId) => !lexicalById.has(sourceId));
  const summaries = missingIds.length === 0 ? [] : await lexicalIndex.sourceSummaries({ sourceIds: missingIds, boxScope });
  const summaryById = new Map(summaries.map((summary) => [summary.sourceId, summary]));
  const sources = fusedIds.flatMap((sourceId): SearchSource[] => {
    const lexical = lexicalById.get(sourceId);
    if (lexical !== undefined) return [lexical];
    const summary = summaryById.get(sourceId);
    if (summary === undefined) return [];
    return [{ ...summary, score: 0, hits: [] }];
  });
  const timings = {
    lexicalMilliseconds,
    embeddingMilliseconds: embedding.milliseconds,
    vectorMilliseconds: stopwatch.monotonicMilliseconds() - vectorStarted,
  };
  return { strategy: outcome.strategy, sources, vectorLeg: vectorOutcome.status, timings };
}
