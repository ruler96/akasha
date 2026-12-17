import { SEARCH_MAX_HITS, SEARCH_COMPACT_SEPARATOR } from './constants';
import { SearchKind, type SearchOrder, type SearchStrategy } from './graph-enums';
import type { SearchHit, SearchOutcome, SearchSource } from './search-sources';
import { Tool } from './tool';

const WHITESPACE_PATTERN = /\s+/g;
const SUPERSEDED_MARK = '[superseded]';

type CompactHit = { source: SearchSource; hit: SearchHit };

function locatorOf({ hit }: { hit: SearchHit }): string {
  const kind = hit.isSuperseded ? `${hit.kind} ${SUPERSEDED_MARK}` : hit.kind;
  if (hit.position === null || hit.kind !== SearchKind.Excerpt) return kind;
  return `L${hit.position}`;
}

function oneLine({ text }: { text: string }): string {
  return text.replace(WHITESPACE_PATTERN, ' ').trim();
}

function titleOf({ source }: { source: SearchSource }): string {
  const title = oneLine({ text: source.title });
  if (source.supersededBy === null) return title;
  return `${title} [superseded by ${source.supersededBy}]`;
}

function lineOf({ source, hit, queries }: CompactHit & { queries: string[] }): string {
  const matched = queries.length > 1 ? ` {${hit.matchedQueries.join('|')}}` : '';
  const snippet = oneLine({ text: hit.snippet });
  const fields = [source.sourceId, source.box, source.sourceDate, titleOf({ source })];
  return `${fields.join(SEARCH_COMPACT_SEPARATOR)}${SEARCH_COMPACT_SEPARATOR}${locatorOf({ hit })}: ${snippet}${matched}`;
}

function footerOf({
  total,
  shown,
  totalSources,
  shownSources,
  strategy,
  order,
}: {
  total: number;
  shown: number;
  totalSources: number;
  shownSources: number;
  strategy: SearchStrategy;
  order: SearchOrder;
}): string {
  const omittedHits = total === shown ? '' : `, ${total - shown} not shown`;
  const omittedSources = totalSources === shownSources ? '' : `, ${totalSources - shownSources} sources not shown`;
  const omitted = `${omittedHits}${omittedSources}`;
  return `-- ${total} hits in ${totalSources} sources (${strategy}, ${order}${omitted}). ${Tool.ReadSource}(sourceId, offset=position) reads around a line.`;
}

export function formatCompactSearch({
  outcome,
  queries,
  order,
}: {
  outcome: SearchOutcome;
  queries: string[];
  order: SearchOrder;
}): string {
  const hits = outcome.sources.flatMap((source) => source.hits.map((hit): CompactHit => ({ source, hit })));
  const shown = hits.slice(0, SEARCH_MAX_HITS);
  const lines = shown.map(({ source, hit }) => lineOf({ source, hit, queries }));
  const footer = footerOf({
    total: outcome.totalHits,
    shown: shown.length,
    totalSources: outcome.totalSources,
    shownSources: new Set(shown.map(({ source }) => source.sourceId)).size,
    strategy: outcome.strategy,
    order,
  });
  return [...lines, footer].join('\n');
}
