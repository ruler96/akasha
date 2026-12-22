import type { GrantScope } from './boxes';
import { RECIPROCAL_RANK_FUSION_CONSTANT, VECTOR_LEG_FAILURE_LOG, VECTOR_LEG_TIME_BUDGET_MS } from './constants';
import { withProviderBudget } from './deadline';
import { scopeClause } from './graph-queries';
import { reciprocalRankFusion } from './hybrid-search';
import type { Clock } from './clock';
import type { Pause } from './pause';
import { searchSources, type SearchOutcome, type SearchSource } from './search-sources';
import type { SqlDatabase, SqlStatement } from './sql-database';
import type { Embedder } from './embedder';
import { vectorSourceIds, type SourceVectorCache } from './source-vectors';
import { VectorLegStatus, type SearchKind } from './graph-enums';

export type SourceSummary = Omit<SearchSource, 'hits'>;

export type SearchTimings = { lexicalMilliseconds: number; embeddingMilliseconds: number; vectorMilliseconds: number };

export type HybridSearchOutcome = SearchOutcome & { vectorLeg: VectorLegStatus; timings: SearchTimings };

type VectorLegOutcome = { status: VectorLegStatus; sourceIds: string[] };

export function vectorQueryOf({ question, terms }: { question: string | undefined; terms: string[] }): string {
  if (question === undefined) return terms.join(' ');
  return question;
}

function measuredEmbedder({ embedder, embedding }: { embedder: Embedder; embedding: { milliseconds: number } }): Embedder {
  return {
    model: embedder.model,
    dimension: embedder.dimension,
    embed: async (input) => {
      const started = performance.now();
      const vectors = await embedder.embed(input);
      embedding.milliseconds += performance.now() - started;
      return vectors;
    },
  };
}

async function vectorLegOf({
  database,
  scope,
  embedder,
  vectorQuery,
  limit,
  cache,
  budgetMilliseconds,
  clock,
  pause,
}: {
  database: SqlDatabase;
  scope: GrantScope;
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
      work: vectorSourceIds({ database, scope, embedder, query: vectorQuery, limit, cache, budgetMilliseconds, clock }),
      budgetMilliseconds,
      pause,
    });
    return { status: VectorLegStatus.Available, sourceIds };
  } catch (error) {
    console.error(VECTOR_LEG_FAILURE_LOG, error);
    return { status: VectorLegStatus.Unavailable, sourceIds: [] };
  }
}

function sourceSummariesStatement({ sourceIds, scope }: { sourceIds: string[]; scope: GrantScope }): SqlStatement {
  const visibility = scopeClause({ scope, prefix: 's.' });
  return {
    sql: `SELECT s.id AS sourceId, s.title AS title, b.slug AS box, s.original_date AS originalDate, s.ingested_at AS ingestedAt
      FROM sources s JOIN boxes b ON b.id = s.box_id WHERE s.id IN (SELECT value FROM json_each(?))${visibility.sql}`,
    params: [JSON.stringify(sourceIds), ...visibility.params],
  };
}

export async function hybridSearchSources({
  database,
  terms,
  vectorQuery,
  kind,
  scope,
  limit,
  embedder,
  cache,
  vectorBudgetMilliseconds = VECTOR_LEG_TIME_BUDGET_MS,
  clock,
  pause,
}: {
  database: SqlDatabase;
  terms: string[];
  vectorQuery: string;
  kind?: SearchKind;
  scope: GrantScope;
  limit: number;
  embedder: Embedder;
  cache: SourceVectorCache;
  vectorBudgetMilliseconds?: number;
  clock: Clock;
  pause: Pause;
}): Promise<HybridSearchOutcome> {
  const lexicalStarted = performance.now();
  const outcome = await searchSources({ database, terms, kind, scope, limit });
  const lexicalMilliseconds = performance.now() - lexicalStarted;
  const lexicalIds = outcome.sources.map(({ sourceId }) => sourceId);
  const embedding = { milliseconds: 0 };
  const vectorStarted = performance.now();
  const vectorOutcome = await vectorLegOf({
    database,
    scope,
    embedder: measuredEmbedder({ embedder, embedding }),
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
  const summaries =
    missingIds.length === 0 ? [] : await database.all<SourceSummary>(sourceSummariesStatement({ sourceIds: missingIds, scope }));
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
    vectorMilliseconds: performance.now() - vectorStarted,
  };
  return { strategy: outcome.strategy, sources, vectorLeg: vectorOutcome.status, timings };
}
