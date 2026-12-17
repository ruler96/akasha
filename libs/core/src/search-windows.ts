import type { GrantScope } from './boxes';
import {
  SEARCH_WINDOW_BUDGET_BYTES,
  SEARCH_WINDOW_CONTEXT_CHARACTERS,
  SEARCH_WINDOW_LINE_SLACK_CHARACTERS,
  SEARCH_WINDOW_MAX_CHARACTERS,
  SEARCH_WINDOW_MAX_PER_SOURCE,
} from './constants';
import { SearchKind } from './graph-enums';
import { readableSourceStatement, type ReadableSourceRow } from './role-queries';
import type { SearchHit, SearchOutcome, SearchSource } from './search-sources';
import type { SqlDatabase } from './sql-database';

const LINE_BREAK = '\n';
const textEncoder = new TextEncoder();

export type SearchWindow = { start: number; end: number; text: string; matchedQueries: string[] };

export type WindowedSource = SearchSource & { windows: SearchWindow[] };

export type WindowedOutcome = Omit<SearchOutcome, 'sources'> & { sources: WindowedSource[]; windowsLeftOut: number };

type RankedWindow = SearchWindow & { rank: number };

export function isWindowHit({ hit }: { hit: SearchHit }): boolean {
  return hit.kind === SearchKind.Excerpt && hit.position !== null;
}

function lineStartNear({ text, from }: { text: string; from: number }): number {
  if (from === 0) return 0;
  const lineStart = text.lastIndexOf(LINE_BREAK, from - 1) + 1;
  return from - lineStart <= SEARCH_WINDOW_LINE_SLACK_CHARACTERS ? lineStart : from;
}

function lineEndNear({ text, to }: { text: string; to: number }): number {
  const lineBreak = text.indexOf(LINE_BREAK, to);
  const lineEnd = lineBreak === -1 ? text.length : lineBreak;
  return lineEnd - to <= SEARCH_WINDOW_LINE_SLACK_CHARACTERS ? lineEnd : to;
}

function windowAround({
  text,
  position,
  rank,
  matchedQueries,
}: {
  text: string;
  position: number;
  rank: number;
  matchedQueries: string[];
}): RankedWindow {
  const center = Math.min(position, text.length);
  const start = lineStartNear({ text, from: Math.max(0, center - SEARCH_WINDOW_CONTEXT_CHARACTERS) });
  const end = lineEndNear({ text, to: Math.min(text.length, center + SEARCH_WINDOW_CONTEXT_CHARACTERS) });
  return { start, end, text: text.slice(start, end), rank, matchedQueries: [...matchedQueries] };
}

function mergeOverlapping({ text, windows }: { text: string; windows: RankedWindow[] }): RankedWindow[] {
  return [...windows]
    .sort((left, right) => left.start - right.start)
    .reduce<RankedWindow[]>((merged, window) => {
      const previous = merged.at(-1);
      if (previous === undefined || window.start > previous.end) return [...merged, window];
      const end = Math.max(previous.end, window.end);
      if (end - previous.start > SEARCH_WINDOW_MAX_CHARACTERS) {
        return [...merged, { ...window, start: previous.end, text: text.slice(previous.end, window.end) }];
      }
      const matchedQueries = [...new Set([...previous.matchedQueries, ...window.matchedQueries])];
      return [
        ...merged.slice(0, -1),
        { start: previous.start, end, text: text.slice(previous.start, end), rank: Math.min(previous.rank, window.rank), matchedQueries },
      ];
    }, []);
}

function byStart(left: SearchWindow, right: SearchWindow): number {
  return left.start - right.start;
}

function withoutRank({ rank, ...window }: RankedWindow): SearchWindow {
  return window;
}

export function windowsOfSource({ text, hits }: { text: string; hits: SearchHit[] }): { windows: SearchWindow[]; leftOut: number } {
  const around = hits.flatMap((hit, rank) =>
    hit.kind === SearchKind.Excerpt && hit.position !== null
      ? [windowAround({ text, position: hit.position, rank, matchedQueries: hit.matchedQueries })]
      : [],
  );
  const merged = mergeOverlapping({ text, windows: around }).filter((window) => window.text.trim() !== '');
  const kept = [...merged].sort((left, right) => left.rank - right.rank).slice(0, SEARCH_WINDOW_MAX_PER_SOURCE);
  return { windows: kept.sort(byStart).map(withoutRank), leftOut: merged.length - kept.length };
}

function bytesOf({ window }: { window: SearchWindow }): number {
  return textEncoder.encode(window.text).length;
}

export function budgetWindows({ sources }: { sources: WindowedSource[] }): { sources: WindowedSource[]; leftOut: number } {
  const candidates = sources
    .flatMap((source, sourceIndex) => source.windows.map((window, windowIndex) => ({ window, sourceIndex, windowIndex })))
    .sort((left, right) => left.windowIndex - right.windowIndex || left.sourceIndex - right.sourceIndex);
  const { kept } = candidates.reduce<{ used: number; kept: Set<SearchWindow> }>(
    ({ used, kept: accepted }, { window }) => {
      const size = bytesOf({ window });
      if (used + size > SEARCH_WINDOW_BUDGET_BYTES) return { used, kept: accepted };
      return { used: used + size, kept: accepted.add(window) };
    },
    { used: 0, kept: new Set() },
  );
  const budgeted = sources
    .map((source) => ({ ...source, windows: source.windows.filter((window) => kept.has(window)) }))
    .filter((source) => source.windows.length > 0 || source.hits.some((hit) => !isWindowHit({ hit })));
  return { sources: budgeted, leftOut: candidates.length - kept.size };
}

export async function attachWindows({
  database,
  scope,
  outcome,
}: {
  database: SqlDatabase;
  scope: GrantScope;
  outcome: SearchOutcome;
}): Promise<WindowedOutcome> {
  const prepared = await Promise.all(
    outcome.sources.map(async (source) => {
      const row = await database.first<ReadableSourceRow>(readableSourceStatement({ scope, sourceId: source.sourceId }));
      const text = row === null || row.text === null ? '' : row.text;
      const { windows, leftOut } = windowsOfSource({ text, hits: source.hits });
      return { source: { ...source, windows }, leftOut };
    }),
  );
  const budgeted = budgetWindows({ sources: prepared.map(({ source }) => source) });
  const leftOutBeforeBudget = prepared.reduce((count, { leftOut }) => count + leftOut, 0);
  return { ...outcome, sources: budgeted.sources, windowsLeftOut: leftOutBeforeBudget + budgeted.leftOut };
}
