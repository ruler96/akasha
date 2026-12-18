import type { GrantScope } from './boxes';
import {
  SEARCH_FALLBACK_MIN_SOURCES,
  SEARCH_PASSAGE_SOURCES_COUNT,
  SEARCH_PASSAGES_BUDGET_BYTES,
  SEARCH_PREFIX_MIN_LENGTH,
} from './constants';
import { SearchStrategy, TermMatch, type SearchKind } from './graph-enums';
import { searchStatement, type SearchRow } from './graph-queries';
import { passageSourceIds } from './search-passages';
import { holdsEveryTerm } from './source-passages';
import { readSourcePassages, type SourcePassages } from './source-page';
import type { SqlDatabase } from './sql-database';

export type SearchHit = Pick<SearchRow, 'kind' | 'reference' | 'snippet' | 'position'>;

export type SearchSource = Pick<SearchRow, 'sourceId' | 'title' | 'box' | 'originalDate' | 'ingestedAt' | 'score'> & { hits: SearchHit[] };

export type SearchOutcome = { strategy: SearchStrategy; sources: SearchSource[] };

export type SearchPassages = Pick<SourcePassages, 'length' | 'matchCount' | 'passages' | 'passagesLeftOut' | 'otherMatchOffsets'>;

export type SearchSourceWithPassages = SearchSource & { passages: SearchPassages | null };

export type SearchOutcomeWithPassages = { strategy: SearchStrategy; sources: SearchSourceWithPassages[] };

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

function passagesOf({ passages, terms }: { passages: SourcePassages | null; terms: string[] }): SearchPassages | null {
  if (passages === null) return null;
  const { length, matchCount, passages: kept, passagesLeftOut, otherMatchOffsets } = passages;
  const covering = kept.filter((passage) => holdsEveryTerm({ text: passage.text, terms }));
  return { length, matchCount, passages: covering, passagesLeftOut, otherMatchOffsets };
}

export async function searchWithPassages({
  database,
  scope,
  terms,
  outcome,
}: {
  database: SqlDatabase;
  scope: GrantScope;
  terms: string[];
  outcome: SearchOutcome;
}): Promise<SearchOutcomeWithPassages> {
  const budgetBytes = Math.floor(SEARCH_PASSAGES_BUDGET_BYTES / SEARCH_PASSAGE_SOURCES_COUNT);
  const sources = await Promise.all(
    outcome.sources.map(async (source, index) => ({
      ...source,
      passages:
        index < SEARCH_PASSAGE_SOURCES_COUNT
          ? passagesOf({ passages: await readSourcePassages({ database, scope, sourceId: source.sourceId, terms, budgetBytes }), terms })
          : null,
    })),
  );
  return { strategy: outcome.strategy, sources };
}
