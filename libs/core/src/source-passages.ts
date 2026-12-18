import {
  SEARCH_PREFIX_MIN_LENGTH,
  SOURCE_MATCH_MAP_MAX_ENTRIES,
  SOURCE_PASSAGE_CONTEXT_CHARACTERS,
  SOURCE_PASSAGE_LINE_SLACK_CHARACTERS,
  SOURCE_PASSAGE_MAX_CHARACTERS,
  TERMS_MAX_COUNT,
} from './constants';
import { contentTerms, escapeRegex, foldText, wholeWordRegex } from './text';

const LINE_BREAK = '\n';
const WORD_START_BOUNDARY = '(?<![\\p{L}\\p{N}])';
const textEncoder = new TextEncoder();

export type SourcePassage = { offset: number; text: string };

export type PassageSelection = { matchCount: number; passages: SourcePassage[]; passagesLeftOut: number; otherMatchOffsets: number[] };

type Match = { offset: number; length: number; term: string };

type Window = { start: number; end: number; terms: Set<string> };

export function readingTerms({ query }: { query: string | string[] }): string[] {
  const terms = [...new Set(contentTerms({ text: [query].flat().join(' ') }))];
  if (terms.length === 0) throw new Error('Provide at least one term with letters or numbers');
  if (terms.length > TERMS_MAX_COUNT) throw new Error(`Provide at most ${TERMS_MAX_COUNT} distinct terms`);
  return terms;
}

function termPattern({ term }: { term: string }): RegExp {
  if (term.length < SEARCH_PREFIX_MIN_LENGTH) return wholeWordRegex({ word: term });
  return new RegExp(`${WORD_START_BOUNDARY}${escapeRegex({ text: term })}`, 'gu');
}

function matchesOf({ text, terms }: { text: string; terms: string[] }): Match[] {
  const folded = foldText({ text });
  return terms.flatMap((term) =>
    Array.from(folded.matchAll(termPattern({ term })), (found) => ({ offset: found.index, length: found[0].length, term })),
  );
}

function lineStartNear({ text, from }: { text: string; from: number }): number {
  if (from === 0) return 0;
  const lineStart = text.lastIndexOf(LINE_BREAK, from - 1) + 1;
  return from - lineStart <= SOURCE_PASSAGE_LINE_SLACK_CHARACTERS ? lineStart : from;
}

function lineEndNear({ text, to }: { text: string; to: number }): number {
  const lineBreak = text.indexOf(LINE_BREAK, to);
  const lineEnd = lineBreak === -1 ? text.length : lineBreak;
  return lineEnd - to <= SOURCE_PASSAGE_LINE_SLACK_CHARACTERS ? lineEnd : to;
}

function windowAround({ text, match }: { text: string; match: Match }): Window {
  const start = lineStartNear({ text, from: Math.max(0, match.offset - SOURCE_PASSAGE_CONTEXT_CHARACTERS) });
  const end = lineEndNear({ text, to: Math.min(text.length, match.offset + match.length + SOURCE_PASSAGE_CONTEXT_CHARACTERS) });
  return { start, end, terms: new Set([match.term]) };
}

function mergeOverlapping({ windows }: { windows: Window[] }): Window[] {
  return [...windows]
    .sort((left, right) => left.start - right.start)
    .reduce<Window[]>((merged, window) => {
      const previous = merged.at(-1);
      if (previous === undefined || window.start > previous.end) return [...merged, window];
      const end = Math.max(previous.end, window.end);
      if (end - previous.start > SOURCE_PASSAGE_MAX_CHARACTERS) return [...merged, { ...window, start: previous.end }];
      return [...merged.slice(0, -1), { start: previous.start, end, terms: new Set([...previous.terms, ...window.terms]) }];
    }, []);
}

function bytesOf({ text }: { text: string }): number {
  return textEncoder.encode(text).length;
}

function byRelevance(left: Window, right: Window): number {
  return right.terms.size - left.terms.size || left.start - right.start;
}

function keepWithinBudget({ text, windows, budgetBytes }: { text: string; windows: Window[]; budgetBytes: number }): Window[] {
  const { kept } = [...windows].sort(byRelevance).reduce<{ used: number; kept: Window[] }>(
    (state, window) => {
      const size = bytesOf({ text: text.slice(window.start, window.end) });
      if (state.used + size > budgetBytes) return state;
      return { used: state.used + size, kept: [...state.kept, window] };
    },
    { used: 0, kept: [] },
  );
  return kept.sort((left, right) => left.start - right.start);
}

export function holdsEveryTerm({ text, terms }: { text: string; terms: string[] }): boolean {
  const matchedTerms = new Set(matchesOf({ text, terms }).map((match) => match.term));
  return terms.every((term) => matchedTerms.has(term));
}

export function selectPassages({ text, terms, budgetBytes }: { text: string; terms: string[]; budgetBytes: number }): PassageSelection {
  const matches = matchesOf({ text, terms });
  const windows = mergeOverlapping({ windows: matches.map((match) => windowAround({ text, match })) });
  const kept = keepWithinBudget({ text, windows, budgetBytes });
  const isOutsideKept = ({ offset }: Match): boolean => !kept.some((window) => offset >= window.start && offset < window.end);
  const otherMatchOffsets = [...new Set(matches.filter(isOutsideKept).map((match) => match.offset))]
    .sort((left, right) => left - right)
    .slice(0, SOURCE_MATCH_MAP_MAX_ENTRIES);
  return {
    matchCount: matches.length,
    passages: kept.map((window) => ({ offset: window.start, text: text.slice(window.start, window.end) })),
    passagesLeftOut: windows.length - kept.length,
    otherMatchOffsets,
  };
}
