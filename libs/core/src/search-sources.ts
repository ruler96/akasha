import type { GrantScope } from './boxes';
import { SEARCH_FALLBACK_MIN_SOURCES, SEARCH_PREFIX_MIN_LENGTH } from './constants';
import { SearchStrategy, TermMatch, type SearchKind } from './graph-enums';
import { searchStatement, type SearchRow } from './graph-queries';
import type { SqlDatabase } from './sql-database';

export type SearchHit = Pick<SearchRow, 'kind' | 'reference' | 'snippet' | 'position'>;

export type SearchSource = Pick<SearchRow, 'sourceId' | 'title' | 'box' | 'originalDate' | 'ingestedAt' | 'score'> & { hits: SearchHit[] };

export type SearchOutcome = { strategy: SearchStrategy; sources: SearchSource[] };

function groupBySource({ rows }: { rows: SearchRow[] }): SearchSource[] {
  return rows.reduce<SearchSource[]>((sources, { kind, reference, snippet, position, ...source }) => {
    const hit: SearchHit = { kind, reference, snippet, position };
    const current = sources.find((candidate) => candidate.sourceId === source.sourceId);
    if (current === undefined) return [...sources, { ...source, hits: [hit] }];
    current.hits.push(hit);
    return sources;
  }, []);
}

export async function searchSources({
  database,
  terms,
  kind,
  scope,
  limit,
}: {
  database: SqlDatabase;
  terms: string[];
  kind?: SearchKind;
  scope: GrantScope;
  limit: number;
}): Promise<SearchOutcome> {
  const strict = groupBySource({
    rows: await database.all<SearchRow>(searchStatement({ terms, match: TermMatch.All, kind, scope, limit })),
  });
  const isEnough = strict.length >= Math.min(SEARCH_FALLBACK_MIN_SOURCES, limit);
  if (isEnough) return { strategy: SearchStrategy.AllTerms, sources: strict };
  const relaxedRows = await database.all<SearchRow>(
    searchStatement({ terms, match: TermMatch.Any, prefixMinLength: SEARCH_PREFIX_MIN_LENGTH, kind, scope, limit }),
  );
  return { strategy: SearchStrategy.AnyTermPrefix, sources: groupBySource({ rows: relaxedRows }) };
}
