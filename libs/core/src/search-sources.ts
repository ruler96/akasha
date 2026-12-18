import type { GrantScope } from './boxes';
import { DATABASE_TRUE, SEARCH_FALLBACK_MIN_SOURCES, SEARCH_PREFIX_MIN_LENGTH } from './constants';
import { SearchStrategy, TermMatch, type SearchKind } from './graph-enums';
import { searchStatement, type SearchRow } from './graph-queries';
import { passageSourceIds } from './search-passages';
import type { SqlDatabase } from './sql-database';

export type SearchHit = Pick<SearchRow, 'kind' | 'reference' | 'snippet' | 'position'>;

export type SearchSource = Pick<SearchRow, 'sourceId' | 'title' | 'box' | 'originalDate' | 'ingestedAt' | 'score'> & {
  injectionSuspected: boolean;
  hits: SearchHit[];
};

export type SearchOutcome = { strategy: SearchStrategy; sources: SearchSource[] };

function groupBySource({ rows }: { rows: SearchRow[] }): SearchSource[] {
  return rows.reduce<SearchSource[]>((sources, { kind, reference, snippet, position, injectionSuspected, ...source }) => {
    const hit: SearchHit = { kind, reference, snippet, position };
    const current = sources.find((candidate) => candidate.sourceId === source.sourceId);
    if (current === undefined) return [...sources, { ...source, injectionSuspected: injectionSuspected === DATABASE_TRUE, hits: [hit] }];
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
  const minSources = Math.min(SEARCH_FALLBACK_MIN_SOURCES, limit);
  if (strict.length >= minSources) return { strategy: SearchStrategy.AllTerms, sources: strict };
  const sourceIds = await passageSourceIds({ database, terms, kind, scope });
  const passageRows =
    sourceIds.length === 0
      ? []
      : await database.all<SearchRow>(searchStatement({ terms, match: TermMatch.Any, kind, sourceIds, scope, limit }));
  const strictIds = new Set(strict.map((source) => source.sourceId));
  const passageOnly = groupBySource({ rows: passageRows }).filter((source) => !strictIds.has(source.sourceId));
  const prioritized = [...strict, ...passageOnly].slice(0, limit);
  if (passageOnly.length > 0 && prioritized.length >= minSources) return { strategy: SearchStrategy.PassageTerms, sources: prioritized };
  const relaxedRows = await database.all<SearchRow>(
    searchStatement({ terms, match: TermMatch.Any, prefixMinLength: SEARCH_PREFIX_MIN_LENGTH, kind, scope, limit }),
  );
  const relaxed = groupBySource({ rows: relaxedRows });
  if (passageOnly.length === 0) return { strategy: SearchStrategy.AnyTermPrefix, sources: relaxed };
  const prioritizedIds = new Set(prioritized.map((source) => source.sourceId));
  const sources = [...prioritized, ...relaxed.filter((source) => !prioritizedIds.has(source.sourceId))].slice(0, limit);
  return { strategy: SearchStrategy.PassageTerms, sources };
}
