import type { GrantScope } from './boxes';
import { RECIPROCAL_RANK_FUSION_CONSTANT, VECTOR_LEG_TIME_BUDGET_MS } from './constants';
import { scopeClause } from './graph-queries';
import { reciprocalRankFusion } from './hybrid-search';
import { searchSources, type SearchOutcome, type SearchSource } from './search-sources';
import type { SqlDatabase, SqlStatement } from './sql-database';
import { vectorSourceIds, type SourceVectorCache, type Embedder } from './source-vectors';
import { VectorLegStatus, type SearchKind } from './graph-enums';

export type SourceSummary = Omit<SearchSource, 'hits'>;

export type HybridSearchOutcome = SearchOutcome & { vectorLeg: VectorLegStatus };

type VectorLegOutcome = { status: VectorLegStatus; sourceIds: string[] };

const VECTOR_LEG_BUDGET_EXCEEDED_MESSAGE = 'The vector leg exceeded its time budget';

export function vectorQueryOf({ question, terms }: { question: string | undefined; terms: string[] }): string {
  if (question === undefined) return terms.join(' ');
  return question;
}

function withinBudget<Value>({ work, budgetMilliseconds }: { work: Promise<Value>; budgetMilliseconds: number }): Promise<Value> {
  let expiry: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    expiry = setTimeout(() => reject(new Error(VECTOR_LEG_BUDGET_EXCEEDED_MESSAGE)), budgetMilliseconds);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(expiry));
}

async function vectorLegOf({
  database,
  scope,
  embedder,
  vectorQuery,
  limit,
  cache,
  budgetMilliseconds,
}: {
  database: SqlDatabase;
  scope: GrantScope;
  embedder: Embedder;
  vectorQuery: string;
  limit: number;
  cache: SourceVectorCache;
  budgetMilliseconds: number;
}): Promise<VectorLegOutcome> {
  try {
    const sourceIds = await withinBudget({
      work: vectorSourceIds({ database, scope, embedder, query: vectorQuery, limit, cache, budgetMilliseconds }),
      budgetMilliseconds,
    });
    return { status: VectorLegStatus.Available, sourceIds };
  } catch {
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
}): Promise<HybridSearchOutcome> {
  const outcome = await searchSources({ database, terms, kind, scope, limit });
  const lexicalIds = outcome.sources.map(({ sourceId }) => sourceId);
  const vectorOutcome = await vectorLegOf({
    database,
    scope,
    embedder,
    vectorQuery,
    limit,
    cache,
    budgetMilliseconds: vectorBudgetMilliseconds,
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
  return { strategy: outcome.strategy, sources, vectorLeg: vectorOutcome.status };
}
