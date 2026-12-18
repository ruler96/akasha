import type { GrantScope } from './boxes';
import { RECIPROCAL_RANK_FUSION_CONSTANT } from './constants';
import { scopeClause } from './graph-queries';
import { reciprocalRankFusion } from './hybrid-search';
import { searchSources, type SearchOutcome, type SearchSource } from './search-sources';
import type { SqlDatabase, SqlStatement } from './sql-database';
import { vectorSourceIds, type SourceVectorCache, type Embedder } from './source-vectors';
import type { SearchKind } from './graph-enums';

export type SourceSummary = Omit<SearchSource, 'hits'>;

export function vectorQueryOf({ question, terms }: { question: string | undefined; terms: string[] }): string {
  if (question === undefined) return terms.join(' ');
  return question;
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
}: {
  database: SqlDatabase;
  terms: string[];
  vectorQuery: string;
  kind?: SearchKind;
  scope: GrantScope;
  limit: number;
  embedder: Embedder;
  cache: SourceVectorCache;
}): Promise<SearchOutcome> {
  const outcome = await searchSources({ database, terms, kind, scope, limit });
  const lexicalIds = outcome.sources.map(({ sourceId }) => sourceId);
  const vectorIds = await vectorSourceIds({ database, scope, embedder, query: vectorQuery, limit, cache });
  const fusedIds = reciprocalRankFusion({ rankings: [lexicalIds, vectorIds], constant: RECIPROCAL_RANK_FUSION_CONSTANT })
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
  return { strategy: outcome.strategy, sources };
}
