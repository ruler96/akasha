import { SEARCH_FALLBACK_MIN_SOURCES, SEARCH_PREFIX_MIN_LENGTH } from './constants';
import type { BoxScope } from './boxes';
import { SearchStrategy, TermMatch, type SearchKind } from './graph-enums';
import { passageSourceIds } from './search-passages';
import type { LexicalIndex, SearchHit, SearchRow, SearchSource } from './lexical-index-port';

export type SearchOutcome = { strategy: SearchStrategy; sources: SearchSource[] };

function groupBySource({ rows }: { rows: SearchRow[] }): SearchSource[] {
  return rows.reduce<SearchSource[]>((sources, { kind, reference, snippet, position, injectionSuspected, ...source }) => {
    const hit: SearchHit = { kind, reference, snippet, position };
    const current = sources.find((candidate) => candidate.sourceId === source.sourceId);
    if (current === undefined) return [...sources, { ...source, injectionSuspected, hits: [hit] }];
    current.hits.push(hit);
    return sources;
  }, []);
}

export async function searchSources({
  lexicalIndex,
  terms,
  kind,
  boxScope,
  limit,
}: {
  lexicalIndex: LexicalIndex;
  terms: string[];
  kind?: SearchKind;
  boxScope: BoxScope;
  limit: number;
}): Promise<SearchOutcome> {
  const strict = groupBySource({ rows: await lexicalIndex.searchRows({ terms, match: TermMatch.All, kind, boxScope, limit }) });
  const minSources = Math.min(SEARCH_FALLBACK_MIN_SOURCES, limit);
  if (strict.length >= minSources) return { strategy: SearchStrategy.AllTerms, sources: strict };
  const sourceIds = await passageSourceIds({ lexicalIndex, terms, kind, boxScope });
  const passageRows =
    sourceIds.length === 0 ? [] : await lexicalIndex.searchRows({ terms, match: TermMatch.Any, kind, sourceIds, boxScope, limit });
  const strictIds = new Set(strict.map((source) => source.sourceId));
  const passageOnly = groupBySource({ rows: passageRows }).filter((source) => !strictIds.has(source.sourceId));
  const prioritized = [...strict, ...passageOnly].slice(0, limit);
  if (passageOnly.length > 0 && prioritized.length >= minSources) return { strategy: SearchStrategy.PassageTerms, sources: prioritized };
  const relaxedRows = await lexicalIndex.searchRows({
    terms,
    match: TermMatch.Any,
    prefixMinLength: SEARCH_PREFIX_MIN_LENGTH,
    kind,
    boxScope,
    limit,
  });
  const relaxed = groupBySource({ rows: relaxedRows });
  if (passageOnly.length === 0) return { strategy: SearchStrategy.AnyTermPrefix, sources: relaxed };
  const prioritizedIds = new Set(prioritized.map((source) => source.sourceId));
  const sources = [...prioritized, ...relaxed.filter((source) => !prioritizedIds.has(source.sourceId))].slice(0, limit);
  return { strategy: SearchStrategy.PassageTerms, sources };
}
