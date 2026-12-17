import { SEARCH_COMPACT_SEPARATOR } from './constants';
import type { SearchOrder } from './graph-enums';
import type { SearchHit } from './search-sources';
import { isWindowHit, type SearchWindow, type WindowedOutcome, type WindowedSource } from './search-windows';
import { Tool } from './tool';

const WHITESPACE_PATTERN = /\s+/g;
const SUPERSEDED_MARK = '[superseded]';
const LABEL_INDENT = '  ';
const TEXT_INDENT = '    ';
const LINE_BREAK = '\n';

function locatorOf({ hit }: { hit: SearchHit }): string {
  return hit.isSuperseded ? `${hit.kind} ${SUPERSEDED_MARK}` : hit.kind;
}

function oneLine({ text }: { text: string }): string {
  return text.replace(WHITESPACE_PATTERN, ' ').trim();
}

function headerOf({ source }: { source: WindowedSource }): string {
  const title = oneLine({ text: source.title });
  const supersededTitle = source.supersededBy === null ? title : `${title} [superseded by ${source.supersededBy}]`;
  return [source.sourceId, source.box, source.sourceDate, supersededTitle].join(SEARCH_COMPACT_SEPARATOR);
}

function matchedOf({ matchedQueries, queries }: { matchedQueries: string[]; queries: string[] }): string {
  return queries.length > 1 ? ` {${matchedQueries.join('|')}}` : '';
}

function windowLinesOf({ window, queries }: { window: SearchWindow; queries: string[] }): string[] {
  const label = `${LABEL_INDENT}@${window.start}-${window.end}${matchedOf({ matchedQueries: window.matchedQueries, queries })}`;
  return [
    label,
    ...window.text
      .trimEnd()
      .split(LINE_BREAK)
      .map((line) => `${TEXT_INDENT}${line}`),
  ];
}

function hitLineOf({ hit, queries }: { hit: SearchHit; queries: string[] }): string {
  const snippet = oneLine({ text: hit.snippet });
  return `${LABEL_INDENT}${locatorOf({ hit })}: ${snippet}${matchedOf({ matchedQueries: hit.matchedQueries, queries })}`;
}

function sourceLinesOf({ source, queries }: { source: WindowedSource; queries: string[] }): string[] {
  const hitLines = source.hits.filter((hit) => !isWindowHit({ hit })).map((hit) => hitLineOf({ hit, queries }));
  const windowLines = source.windows.flatMap((window) => windowLinesOf({ window, queries }));
  return [headerOf({ source }), ...hitLines, ...windowLines];
}

function footerOf({ outcome, order }: { outcome: WindowedOutcome; order: SearchOrder }): string {
  const sourcesLeftOut = outcome.totalSources - outcome.sources.length;
  const omittedSources = sourcesLeftOut === 0 ? '' : `, ${sourcesLeftOut} sources not shown`;
  const omittedWindows = outcome.windowsLeftOut === 0 ? '' : `, ${outcome.windowsLeftOut} passages not shown`;
  const isTrimmed = sourcesLeftOut > 0 || outcome.windowsLeftOut > 0;
  const remedy = isTrimmed ? ' A narrower query lists what was left out.' : '';
  return `-- ${outcome.totalHits} hits in ${outcome.totalSources} sources (${outcome.strategy}, ${order}${omittedSources}${omittedWindows}). ${Tool.ReadSource}(sourceId, offset=start) reads the whole text from a passage.${remedy}`;
}

export function formatCompactSearch({
  outcome,
  queries,
  order,
}: {
  outcome: WindowedOutcome;
  queries: string[];
  order: SearchOrder;
}): string {
  const lines = outcome.sources.flatMap((source) => sourceLinesOf({ source, queries }));
  return [...lines, footerOf({ outcome, order })].join(LINE_BREAK);
}
