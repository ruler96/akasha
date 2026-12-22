import {
  AgentRole,
  domainsAllowedFor,
  encodeVector,
  SEARCH_LINES_PER_SOURCE,
  segmentsOf,
  SearchKind,
  sensitivitiesAllowedFor,
  TermMatch,
  VECTOR_SCAN_PAGE_ROWS,
  type EmbeddedChunkVector,
  type GrantScope,
  type IndexedChunk,
  type LexicalQuery,
  type PassagePositionRow,
  type SearchRow,
  type SourceSummary,
} from '../src';
import type { SearchStore, SeedBox, SeedSource } from './search-store';

type MemoryBox = SeedBox & { id: number };

type MemorySource = {
  sourceId: string;
  box: MemoryBox;
  title: string;
  text: string;
  originalDate: string | null;
  injectionSuspected: boolean;
};

type MemoryRow = { kind: SearchKind; reference: number; sourceId: string; text: string; position: number | null };

type MemoryChunk = { rowId: number; sourceId: string; model: string; vector: string; box: MemoryBox };

type MemoryFailure = { attempts: number; nextAttemptAt: number; failure: string };

const MEMORY_INGESTED_AT = '2026-01-01T00:00:00.000Z';
const TOKEN_SEPARATOR_PATTERN = /[^\p{L}\p{N}]+/u;
const COMBINING_MARK_PATTERN = /\p{M}/gu;

function tokensOf({ text }: { text: string }): string[] {
  return text
    .normalize('NFD')
    .replace(COMBINING_MARK_PATTERN, '')
    .toLowerCase()
    .split(TOKEN_SEPARATOR_PATTERN)
    .filter((token) => token.length > 0);
}

function termMatches({ term, tokens, prefixMinLength }: { term: string; tokens: string[]; prefixMinLength?: number }): boolean {
  const words = tokensOf({ text: term });
  const isPrefix = prefixMinLength !== undefined && term.length >= prefixMinLength;
  if (isPrefix) return tokens.some((token) => words.every((word) => token.startsWith(word)));
  return tokens.some((_, start) => words.every((word, offset) => tokens[start + offset] === word));
}

function isVisible({ scope, box }: { scope: GrantScope; box: MemoryBox }): boolean {
  const isOwner = scope.role === AgentRole.Owner;
  if (!domainsAllowedFor({ role: scope.role }).includes(box.domain)) return false;
  if (!sensitivitiesAllowedFor({ role: scope.role }).includes(box.sensitivity)) return false;
  if (scope.allowedBoxes !== null && !scope.allowedBoxes.includes(box.slug)) return false;
  return isOwner || scope.allowedBoxes !== null || !box.restricted;
}

function matchedTermsOf({ row, terms, prefixMinLength }: { row: MemoryRow; terms: string[]; prefixMinLength?: number }): number {
  const tokens = tokensOf({ text: row.text });
  return terms.filter((term) => termMatches({ term, tokens, prefixMinLength })).length;
}

export function memorySearchStore(): SearchStore {
  const boxes = new Map<string, MemoryBox>();
  const sources = new Map<string, MemorySource>();
  const rows: MemoryRow[] = [];
  const chunks: MemoryChunk[] = [];
  const failures = new Map<string, MemoryFailure>();
  let sequence = 0;

  function boxOf({ slug }: { slug: string }): MemoryBox {
    const box = boxes.get(slug);
    if (box === undefined) throw new Error(`Unknown box ${slug}`);
    return box;
  }

  function visibleSource({ scope, sourceId }: { scope: GrantScope; sourceId: string }): boolean {
    const source = sources.get(sourceId);
    if (source === undefined) return false;
    return isVisible({ scope, box: source.box });
  }

  function hasChunks({ sourceId }: { sourceId: string }): boolean {
    return chunks.some((chunk) => chunk.sourceId === sourceId);
  }

  function isBackedOff({ sourceId, now }: { sourceId: string; now: number }): boolean {
    const failure = failures.get(sourceId);
    if (failure === undefined) return false;
    return failure.nextAttemptAt > now;
  }

  function unembeddedSourceIds({ now }: { now: number }): string[] {
    return [...sources.keys()].filter((sourceId) => !hasChunks({ sourceId }) && !isBackedOff({ sourceId, now })).sort();
  }

  function sourceRowsOf({ scope, query }: { scope: GrantScope; query: LexicalQuery }): MemoryRow[] {
    return rows.filter(
      (row) =>
        (query.kind === undefined || row.kind === query.kind) &&
        (query.sourceIds === undefined || query.sourceIds.includes(row.sourceId)) &&
        visibleSource({ scope, sourceId: row.sourceId }) &&
        (query.match === TermMatch.All
          ? query.terms.every((term) => matchedTermsOf({ row, terms: [term], prefixMinLength: query.prefixMinLength }) > 0)
          : matchedTermsOf({ row, terms: query.terms, prefixMinLength: query.prefixMinLength }) > 0),
    );
  }

  return {
    seedBox: async (box) => {
      boxes.set(box.slug, { ...box, id: boxes.size + 1 });
    },
    seedSource: async (seed: SeedSource) => {
      const box = boxOf({ slug: seed.boxSlug });
      sources.set(seed.sourceId, {
        sourceId: seed.sourceId,
        box,
        title: seed.title,
        text: seed.text,
        originalDate: seed.originalDate,
        injectionSuspected: seed.injectionSuspected,
      });
      rows.push({ kind: SearchKind.Title, reference: (sequence += 1), sourceId: seed.sourceId, text: seed.title, position: null });
      segmentsOf({ text: seed.text }).forEach((excerpt) =>
        rows.push({
          kind: SearchKind.Excerpt,
          reference: (sequence += 1),
          sourceId: seed.sourceId,
          text: excerpt.quote,
          position: excerpt.spanStart,
        }),
      );
    },
    lexicalIndex: {
      searchRows: async (query) => {
        if (query.terms.length === 0) throw new Error('Search without terms');
        const matched = sourceRowsOf({ scope: query.scope, query }).map((row) => ({
          row,
          score: matchedTermsOf({ row, terms: query.terms, prefixMinLength: query.prefixMinLength }),
        }));
        const sourceScoreOf = (sourceId: string): number =>
          Math.max(...matched.filter(({ row }) => row.sourceId === sourceId).map(({ score }) => score));
        const orderedSourceIds = [...new Set(matched.map(({ row }) => row.sourceId))].sort(
          (left, right) => sourceScoreOf(right) - sourceScoreOf(left) || left.localeCompare(right),
        );
        const orderedLines = [...matched].sort((left, right) => right.score - left.score || left.row.reference - right.row.reference);
        return orderedLines
          .map(({ row, score }, index) => ({
            row,
            score,
            sourceRank: orderedSourceIds.indexOf(row.sourceId) + 1,
            lineRank: orderedLines.slice(0, index + 1).filter((line) => line.row.sourceId === row.sourceId).length,
          }))
          .filter(({ sourceRank, lineRank }) => sourceRank <= query.limit && lineRank <= SEARCH_LINES_PER_SOURCE)
          .sort((left, right) => left.sourceRank - right.sourceRank || left.lineRank - right.lineRank)
          .map(({ row }): SearchRow => {
            const source = sources.get(row.sourceId);
            if (source === undefined) throw new Error('Search row without source');
            return {
              kind: row.kind,
              reference: row.reference,
              sourceId: row.sourceId,
              snippet: row.text,
              position: row.position,
              score: sourceScoreOf(row.sourceId),
              title: source.title,
              box: source.box.slug,
              originalDate: source.originalDate,
              ingestedAt: MEMORY_INGESTED_AT,
              injectionSuspected: source.injectionSuspected,
            };
          });
      },
      passagePositions: async ({ term, scope, limit }) =>
        rows
          .filter(
            (row) =>
              row.kind === SearchKind.Excerpt &&
              visibleSource({ scope, sourceId: row.sourceId }) &&
              termMatches({ term, tokens: tokensOf({ text: row.text }) }),
          )
          .slice(0, limit)
          .flatMap((row): PassagePositionRow[] => (row.position === null ? [] : [{ sourceId: row.sourceId, position: row.position }])),
      sourceSummaries: async ({ sourceIds, scope }) =>
        sourceIds
          .filter((sourceId) => visibleSource({ scope, sourceId }))
          .flatMap((sourceId): SourceSummary[] => {
            const source = sources.get(sourceId);
            if (source === undefined) return [];
            return [
              {
                sourceId,
                title: source.title,
                box: source.box.slug,
                originalDate: source.originalDate,
                ingestedAt: MEMORY_INGESTED_AT,
                score: 0,
                injectionSuspected: source.injectionSuspected,
              },
            ];
          }),
    },
    vectorIndex: {
      fingerprint: async ({ model }) => {
        const modelChunks = chunks.filter((chunk) => chunk.model === model);
        return {
          count: modelChunks.length,
          newest: modelChunks.reduce((newest, chunk) => Math.max(newest, chunk.rowId), 0),
          total: modelChunks.reduce((total, chunk) => total + chunk.rowId, 0),
        };
      },
      chunkPage: async ({ model, afterChunkId }) =>
        chunks
          .filter((chunk) => chunk.model === model && chunk.rowId > Number(afterChunkId))
          .slice(0, VECTOR_SCAN_PAGE_ROWS)
          .map((chunk): IndexedChunk => ({ chunkId: String(chunk.rowId), sourceId: chunk.sourceId, vector: chunk.vector })),
      visibleChunks: async ({ scope, model }) =>
        chunks
          .filter((chunk) => chunk.model === model && isVisible({ scope, box: chunk.box }))
          .map((chunk) => ({ chunkId: String(chunk.rowId), sourceId: chunk.sourceId })),
      scanPage: async ({ scope, model, afterChunkId }) =>
        chunks
          .filter((chunk) => chunk.model === model && chunk.rowId > Number(afterChunkId) && isVisible({ scope, box: chunk.box }))
          .slice(0, VECTOR_SCAN_PAGE_ROWS)
          .map((chunk): IndexedChunk => ({ chunkId: String(chunk.rowId), sourceId: chunk.sourceId, vector: chunk.vector })),
    },
    embeddingBackfill: {
      hasUnembeddedSource: async ({ now }) => unembeddedSourceIds({ now }).length > 0,
      unembeddedSourceCount: async () => [...sources.keys()].filter((sourceId) => !hasChunks({ sourceId })).length,
      unembeddedSources: async ({ limit, now }) =>
        unembeddedSourceIds({ now })
          .slice(0, limit)
          .map((sourceId) => {
            const source = sources.get(sourceId);
            if (source === undefined) throw new Error('Unembedded source vanished');
            return { sourceId, title: source.title };
          }),
      nextRetryAt: async () => {
        const dueAts = [...failures.entries()]
          .filter(([sourceId]) => sources.has(sourceId) && !hasChunks({ sourceId }))
          .map(([, failure]) => failure.nextAttemptAt);
        if (dueAts.length === 0) return null;
        return Math.min(...dueAts);
      },
      sourceText: async ({ sourceId }) => {
        const source = sources.get(sourceId);
        if (source === undefined) return null;
        return source.text;
      },
      failureAttempts: async ({ sourceId }) => {
        const failure = failures.get(sourceId);
        if (failure === undefined) return null;
        return failure.attempts;
      },
      recordFailure: async ({ sourceId, attempts, failure, nextAttemptAt }) => {
        failures.set(sourceId, { attempts, nextAttemptAt, failure });
      },
      saveEmbeddings: async ({ model, sourceId, chunks: embedded }: { model: string; sourceId: string; chunks: EmbeddedChunkVector[] }) => {
        const source = sources.get(sourceId);
        if (source !== undefined) {
          embedded.forEach(({ vector }) =>
            chunks.push({ rowId: (sequence += 1), sourceId, model, vector: encodeVector({ vector }), box: source.box }),
          );
        }
        failures.delete(sourceId);
      },
    },
  };
}
