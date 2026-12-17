import type { GrantScope } from './boxes';
import { DATABASE_TRUE, SEARCH_FALLBACK_MIN_SOURCES, SEARCH_MAX_HITS, SEARCH_PREFIX_MIN_LENGTH } from './constants';
import { SearchOrder, SearchStrategy, TermMatch, type SearchKind } from './graph-enums';
import { searchStatement, type SearchRow } from './graph-queries';
import type { SqlDatabase } from './sql-database';

export type SearchHit = Pick<SearchRow, 'kind' | 'reference' | 'snippet' | 'position'> & {
  isSuperseded: boolean;
  matchedQueries: string[];
};

export type SearchSource = Pick<
  SearchRow,
  'sourceId' | 'title' | 'box' | 'originalDate' | 'ingestedAt' | 'sourceDate' | 'supersededBy' | 'score'
> & { hits: SearchHit[] };

export type QueryOutcome = { strategy: SearchStrategy; sources: SearchSource[] };

export type SearchOutcome = QueryOutcome & { totalHits: number; totalSources: number };

export type SearchQuery = { label: string; terms: string[] };

type SearchParameters = {
  database: SqlDatabase;
  kind?: SearchKind;
  scope: GrantScope;
  limit: number;
  order: SearchOrder;
  linesPerSource: number;
};

function groupBySource({ rows, label }: { rows: SearchRow[]; label: string }): SearchSource[] {
  return rows.reduce<SearchSource[]>((sources, { kind, reference, snippet, position, isSuperseded, ...source }) => {
    const hit: SearchHit = { kind, reference, snippet, position, isSuperseded: isSuperseded === DATABASE_TRUE, matchedQueries: [label] };
    const current = sources.find((candidate) => candidate.sourceId === source.sourceId);
    if (current === undefined) return [...sources, { ...source, hits: [hit] }];
    current.hits.push(hit);
    return sources;
  }, []);
}

async function searchQuery({ query, parameters }: { query: SearchQuery; parameters: SearchParameters }): Promise<QueryOutcome> {
  const { database, kind, scope, limit, order, linesPerSource } = parameters;
  const { terms, label } = query;
  const strictRows = await database.all<SearchRow>(
    searchStatement({ terms, match: TermMatch.All, kind, scope, limit, order, linesPerSource }),
  );
  const strict = groupBySource({ rows: strictRows, label });
  const isEnough = strict.length >= Math.min(SEARCH_FALLBACK_MIN_SOURCES, SEARCH_MAX_HITS, limit);
  if (isEnough) return { strategy: SearchStrategy.AllTerms, sources: strict };
  const relaxedRows = await database.all<SearchRow>(
    searchStatement({ terms, match: TermMatch.Any, prefixMinLength: SEARCH_PREFIX_MIN_LENGTH, kind, scope, limit, order, linesPerSource }),
  );
  return { strategy: SearchStrategy.AnyTermPrefix, sources: groupBySource({ rows: relaxedRows, label }) };
}

function mergeHits({ current, incoming }: { current: SearchHit[]; incoming: SearchHit[] }): SearchHit[] {
  return incoming.reduce<SearchHit[]>((hits, hit) => {
    const duplicate = hits.find((candidate) => candidate.kind === hit.kind && candidate.reference === hit.reference);
    if (duplicate === undefined) return [...hits, hit];
    duplicate.matchedQueries.push(...hit.matchedQueries.filter((label) => !duplicate.matchedQueries.includes(label)));
    return hits;
  }, current);
}

function mergeSources({ outcomes }: { outcomes: QueryOutcome[] }): SearchSource[] {
  return outcomes
    .flatMap((outcome) => outcome.sources)
    .reduce<SearchSource[]>((merged, source) => {
      const current = merged.find((candidate) => candidate.sourceId === source.sourceId);
      if (current === undefined) return [...merged, source];
      current.score = Math.max(current.score, source.score);
      current.hits = mergeHits({ current: current.hits, incoming: source.hits });
      return merged;
    }, []);
}

function compareSources({ order }: { order: SearchOrder }): (left: SearchSource, right: SearchSource) => number {
  const byRelevance = (left: SearchSource, right: SearchSource): number =>
    right.score - left.score || left.sourceId.localeCompare(right.sourceId);
  if (order === SearchOrder.Newest) return (left, right) => right.sourceDate.localeCompare(left.sourceDate) || byRelevance(left, right);
  if (order === SearchOrder.Oldest) return (left, right) => left.sourceDate.localeCompare(right.sourceDate) || byRelevance(left, right);
  return byRelevance;
}

function capHits({ sources, linesPerSource }: { sources: SearchSource[]; linesPerSource: number }): SearchSource[] {
  return sources.reduce<{ remaining: number; capped: SearchSource[] }>(
    ({ remaining, capped }, source) => {
      const hits = source.hits.slice(0, Math.min(linesPerSource, remaining));
      if (hits.length === 0) return { remaining, capped };
      return { remaining: remaining - hits.length, capped: [...capped, { ...source, hits }] };
    },
    { remaining: SEARCH_MAX_HITS, capped: [] },
  ).capped;
}

export async function searchQueries({ queries, ...parameters }: SearchParameters & { queries: SearchQuery[] }): Promise<SearchOutcome> {
  const outcomes = await Promise.all(queries.map((query) => searchQuery({ query, parameters })));
  const isStrict = outcomes.every((outcome) => outcome.strategy === SearchStrategy.AllTerms);
  const merged = mergeSources({ outcomes }).sort(compareSources({ order: parameters.order }));
  const sources = capHits({ sources: merged.slice(0, parameters.limit), linesPerSource: parameters.linesPerSource });
  return {
    strategy: isStrict ? SearchStrategy.AllTerms : SearchStrategy.AnyTermPrefix,
    sources,
    totalHits: merged.reduce((count, source) => count + source.hits.length, 0),
    totalSources: merged.length,
  };
}
