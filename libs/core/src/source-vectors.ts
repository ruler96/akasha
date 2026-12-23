import type { Clock } from './clock';
import {
  EMBEDDING_BATCH_BUDGET_MILLISECONDS,
  EMBEDDING_FAILURE_BACKOFF_BASE_MILLISECONDS,
  EMBEDDING_FAILURE_BACKOFF_MAX_MILLISECONDS,
  EMBEDDING_BATCH_SIZE,
  EMBEDDING_FAILED_MESSAGE,
  EMBEDDING_MAX_CONCURRENT_BATCHES,
  QUERY_DIACRITICS_PATTERN,
  QUERY_SEPARATOR_PATTERN,
  QUERY_VECTOR_CACHE_CAPACITY,
  SOURCE_BACKFILL_SOURCES_PER_ALARM,
  VECTOR_CACHE_BYTE_BUDGET,
  VECTOR_CACHE_CHUNK_OVERHEAD_BYTES,
  VECTOR_CHUNK_CURSOR_START,
  VECTOR_LEG_TIME_BUDGET_MS,
  VECTOR_SCAN_BUDGET_EXCEEDED_MESSAGE,
  VECTOR_SCAN_PAGE_ROWS,
} from './constants';
import type { BoxScope } from './boxes';
import { withProviderBudget } from './deadline';
import { EmbedOutcomeKind, type Embedder } from './embedder';
import type { Pause } from './pause';
import { chunkText, decodeQuantizedVector, quantizeVector } from './source-chunks';
import { nextLocalMidnightMilliseconds } from './locale';
import type { OwnerTimeZone } from './owner-time-zone';
import { SpendCapReachedError } from './spend-ledger';
import type { EmbeddedChunkVector, EmbeddingBackfill, UnembeddedSource } from './embedding-backfill-port';
import type { IndexedChunk, VectorIndex } from './vector-index-port';

export class EmbeddingFailedError extends Error {}

type ChunkToStore = { source: UnembeddedSource; chunkIndex: number; text: string };

export type ChunkVectorCache = {
  fingerprint: string;
  dimensions: number;
  values: Int8Array;
  sourceIds: string[];
  slotByChunkId: Map<string, number>;
};

export type SourceVectorCache = {
  queryVectors: Map<string, number[]>;
  queryCapacity: number;
  chunks: ChunkVectorCache | null;
  loading: { fingerprint: string; chunks: Promise<ChunkVectorCache> } | null;
  generation: number;
};

export function invalidateChunkCache({ cache }: { cache: SourceVectorCache }): void {
  cache.generation += 1;
  cache.chunks = null;
  cache.loading = null;
}

export function createSourceVectorCache({
  queryCapacity = QUERY_VECTOR_CACHE_CAPACITY,
}: { queryCapacity?: number } = {}): SourceVectorCache {
  return { queryVectors: new Map(), queryCapacity, chunks: null, loading: null, generation: 0 };
}

export function normalizedQueryOf({ query }: { query: string }): string {
  return query
    .normalize('NFD')
    .replace(QUERY_DIACRITICS_PATTERN, '')
    .toLowerCase()
    .split(QUERY_SEPARATOR_PATTERN)
    .filter((word) => word.length > 0)
    .join(' ');
}

async function queryVectorOf({
  embedder,
  cache,
  query,
}: {
  embedder: Embedder;
  cache: SourceVectorCache;
  query: string;
}): Promise<number[]> {
  const key = normalizedQueryOf({ query });
  const known = cache.queryVectors.get(key);
  if (known !== undefined) {
    cache.queryVectors.delete(key);
    cache.queryVectors.set(key, known);
    return known;
  }
  const answer = await embedder.embed({ texts: [query] });
  if (answer.outcome === EmbedOutcomeKind.Failed) throw new EmbeddingFailedError(EMBEDDING_FAILED_MESSAGE);
  const [vector] = answer.vectors;
  if (vector === undefined) throw new EmbeddingFailedError(EMBEDDING_FAILED_MESSAGE);
  cache.queryVectors.set(key, vector);
  const [oldestKey] = cache.queryVectors.keys();
  if (cache.queryVectors.size > cache.queryCapacity && oldestKey !== undefined) cache.queryVectors.delete(oldestKey);
  return vector;
}

function failureBackoffMillisecondsOf({ attempts }: { attempts: number }): number {
  return Math.min(EMBEDDING_FAILURE_BACKOFF_BASE_MILLISECONDS * 2 ** attempts, EMBEDDING_FAILURE_BACKOFF_MAX_MILLISECONDS);
}

type Deadline = { at: number; clock: Clock };

function deadlineOf({ clock, budgetMilliseconds }: { clock: Clock; budgetMilliseconds: number }): Deadline {
  return { at: clock.now() + budgetMilliseconds, clock };
}

function assertWithinDeadline({ deadline }: { deadline: Deadline }): void {
  if (deadline.clock.now() >= deadline.at) throw new Error(VECTOR_SCAN_BUDGET_EXCEEDED_MESSAGE);
}

async function loadPagesInto({
  vectorIndex,
  model,
  chunks,
  afterChunkId,
  deadline,
}: {
  vectorIndex: VectorIndex;
  model: string;
  chunks: ChunkVectorCache;
  afterChunkId: string;
  deadline: Deadline;
}): Promise<void> {
  assertWithinDeadline({ deadline });
  const page = await vectorIndex.chunkPage({ model, afterChunkId });
  page.forEach(({ chunkId, sourceId, vector }) => {
    const slot = chunks.sourceIds.length;
    const decoded = decodeQuantizedVector({ encoded: vector });
    if (decoded.length !== chunks.dimensions) throw new Error('Query vector size differs from the stored vectors');
    chunks.values.set(decoded, slot * chunks.dimensions);
    chunks.sourceIds.push(sourceId);
    chunks.slotByChunkId.set(chunkId, slot);
  });
  const lastRow = page.at(-1);
  const hasMorePages = lastRow !== undefined && page.length === VECTOR_SCAN_PAGE_ROWS;
  if (!hasMorePages) return;
  return loadPagesInto({ vectorIndex, model, chunks, afterChunkId: lastRow.chunkId, deadline });
}

async function loadChunkCache({
  vectorIndex,
  cache,
  model,
  fingerprint,
  count,
  dimensions,
  deadline,
}: {
  vectorIndex: VectorIndex;
  cache: SourceVectorCache;
  model: string;
  fingerprint: string;
  count: number;
  dimensions: number;
  deadline: Deadline;
}): Promise<ChunkVectorCache> {
  const generation = cache.generation;
  const chunks: ChunkVectorCache = {
    fingerprint,
    dimensions,
    values: new Int8Array(count * dimensions),
    sourceIds: [],
    slotByChunkId: new Map(),
  };
  await loadPagesInto({ vectorIndex, model, chunks, afterChunkId: VECTOR_CHUNK_CURSOR_START, deadline });
  if (chunks.sourceIds.length !== count) throw new Error('Chunks changed while the cache was loading');
  if (cache.generation === generation) cache.chunks = chunks;
  return chunks;
}

async function chunkCacheOf({
  vectorIndex,
  cache,
  model,
  dimensions,
  cacheByteBudget,
  deadline,
}: {
  vectorIndex: VectorIndex;
  cache: SourceVectorCache;
  model: string;
  dimensions: number;
  cacheByteBudget: number;
  deadline: Deadline;
}): Promise<ChunkVectorCache | null> {
  const { count, newest, total } = await vectorIndex.fingerprint({ model });
  const key = `${model}:${count}:${newest}:${total}`;
  if (cache.chunks !== null && cache.chunks.fingerprint === key && cache.chunks.dimensions === dimensions) return cache.chunks;
  cache.chunks = null;
  if (count * (dimensions + VECTOR_CACHE_CHUNK_OVERHEAD_BYTES) > cacheByteBudget) return null;
  if (cache.loading === null || cache.loading.fingerprint !== key) {
    const loading = loadChunkCache({ vectorIndex, cache, model, fingerprint: key, count, dimensions, deadline }).finally(() => {
      if (cache.loading?.chunks === tracked) cache.loading = null;
    });
    const tracked = loading;
    cache.loading = { fingerprint: key, chunks: tracked };
  }
  return cache.loading.chunks;
}

async function scoreCachedChunks({
  vectorIndex,
  boxScope,
  model,
  query,
  chunks,
  bestBySource,
  deadline,
}: {
  vectorIndex: VectorIndex;
  boxScope: BoxScope;
  model: string;
  query: Int8Array;
  chunks: ChunkVectorCache;
  bestBySource: Map<string, number>;
  deadline: Deadline;
}): Promise<boolean> {
  assertWithinDeadline({ deadline });
  const visibleChunks = await vectorIndex.visibleChunks({ boxScope, model });
  const isConsistent = visibleChunks.every(({ chunkId, sourceId }) => {
    const slot = chunks.slotByChunkId.get(chunkId);
    return slot !== undefined && chunks.sourceIds[slot] === sourceId;
  });
  if (!isConsistent) return false;
  visibleChunks.forEach(({ chunkId, sourceId }) => {
    const slot = chunks.slotByChunkId.get(chunkId);
    if (slot === undefined) throw new Error('Consistent chunk lost its slot');
    const similarity = similarityAt({ values: chunks.values, offset: slot * chunks.dimensions, query });
    const best = bestBySource.get(sourceId);
    if (best === undefined || similarity > best) bestBySource.set(sourceId, similarity);
  });
  return true;
}

function valueAt({ values, index }: { values: Int8Array; index: number }): number {
  const value = values[index];
  if (value === undefined) throw new Error('Index out of range');
  return value;
}

// NB ADR 0019: the dot product runs as a plain loop, the reduce form costs about ten times more per chunk.
function similarityAt({ values, offset, query }: { values: Int8Array; offset: number; query: Int8Array }): number {
  let total = 0;
  for (let dimension = 0; dimension < query.length; dimension += 1) {
    total += valueAt({ values, index: offset + dimension }) * valueAt({ values: query, index: dimension });
  }
  return total;
}

function fullTextOf({ text }: { text: string | null }): string {
  if (text === null) return '';
  return text;
}

async function chunksOf({ embeddings, source }: { embeddings: EmbeddingBackfill; source: UnembeddedSource }): Promise<ChunkToStore[]> {
  const fullText = fullTextOf({ text: await embeddings.sourceText({ sourceId: source.sourceId }) });
  const texts = chunkText({ text: `${source.title}\n${fullText}` });
  return texts.map((text, chunkIndex) => ({ source, chunkIndex, text }));
}

type EmbeddedChunk = { chunk: ChunkToStore; vector: number[] };

function groupsOf<Item>({ items, size }: { items: Item[]; size: number }): Item[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));
}

function vectorAt({ vectors, index }: { vectors: number[][]; index: number }): number[] {
  const vector = vectors[index];
  if (vector === undefined) throw new EmbeddingFailedError(EMBEDDING_FAILED_MESSAGE);
  return vector;
}

export async function hasUnembeddedSources({ embeddings, clock }: { embeddings: EmbeddingBackfill; clock: Clock }): Promise<boolean> {
  return embeddings.hasUnembeddedSource({ now: clock.now() });
}

export async function unembeddedSourceCount({ embeddings }: { embeddings: EmbeddingBackfill }): Promise<number> {
  return embeddings.unembeddedSourceCount();
}

export enum BackfillStatus {
  Embedded = 'Embedded',
  Deferred = 'Deferred',
}

export type BackfillOutcome =
  { status: BackfillStatus.Embedded; embeddedCount: number } | { status: BackfillStatus.Deferred; resumeAtMilliseconds: number };

export async function backfillSourceVectorsUnlessCapped({
  embeddings,
  embedder,
  clock,
  pause,
  ownerTimeZone,
}: {
  embeddings: EmbeddingBackfill;
  embedder: Embedder;
  clock: Clock;
  pause: Pause;
  ownerTimeZone: OwnerTimeZone;
}): Promise<BackfillOutcome> {
  try {
    const embeddedCount = await backfillSourceVectors({ embeddings, embedder, pause, clock });
    return { status: BackfillStatus.Embedded, embeddedCount };
  } catch (error) {
    if (!(error instanceof SpendCapReachedError)) throw error;
    return {
      status: BackfillStatus.Deferred,
      resumeAtMilliseconds: nextLocalMidnightMilliseconds({ milliseconds: clock.now(), timeZone: await ownerTimeZone.current() }),
    };
  }
}

export async function nextSourceRetryAt({ embeddings }: { embeddings: EmbeddingBackfill }): Promise<number | null> {
  return embeddings.nextRetryAt();
}

async function embedBatch({
  batch,
  embedder,
  pause,
}: {
  batch: ChunkToStore[];
  embedder: Embedder;
  pause: Pause;
}): Promise<EmbeddedChunk[]> {
  const answer = await withProviderBudget({
    work: embedder.embed({ texts: batch.map(({ text }) => text) }),
    budgetMilliseconds: EMBEDDING_BATCH_BUDGET_MILLISECONDS,
    pause,
  });
  if (answer.outcome === EmbedOutcomeKind.Failed) throw new EmbeddingFailedError(EMBEDDING_FAILED_MESSAGE);
  return batch.map((chunk, index) => ({ chunk, vector: vectorAt({ vectors: answer.vectors, index }) }));
}

async function embedSourceChunks({
  chunks,
  embedder,
  pause,
}: {
  chunks: ChunkToStore[];
  embedder: Embedder;
  pause: Pause;
}): Promise<EmbeddedChunk[]> {
  const groups = groupsOf({ items: groupsOf({ items: chunks, size: EMBEDDING_BATCH_SIZE }), size: EMBEDDING_MAX_CONCURRENT_BATCHES });
  return groups.reduce<Promise<EmbeddedChunk[]>>(
    async (previous, group) => [
      ...(await previous),
      ...(await Promise.all(group.map((batch) => embedBatch({ batch, embedder, pause })))).flat(),
    ],
    Promise.resolve([]),
  );
}

async function recordFailureOf({
  embeddings,
  sourceId,
  error,
  clock,
}: {
  embeddings: EmbeddingBackfill;
  sourceId: string;
  error: unknown;
  clock: Clock;
}): Promise<null> {
  const previous = await embeddings.failureAttempts({ sourceId });
  const attempts = (previous === null ? 0 : previous) + 1;
  const failure = error instanceof Error ? error.message : String(error);
  await embeddings.recordFailure({
    sourceId,
    attempts,
    failure,
    nextAttemptAt: clock.now() + failureBackoffMillisecondsOf({ attempts }),
  });
  return null;
}

async function embedSourceOrRecordFailure({
  embeddings,
  source,
  embedder,
  pause,
  clock,
}: {
  embeddings: EmbeddingBackfill;
  source: UnembeddedSource;
  embedder: Embedder;
  pause: Pause;
  clock: Clock;
}): Promise<void> {
  const embeddedChunks = await embedSourceChunks({ chunks: await chunksOf({ embeddings, source }), embedder, pause }).catch(
    (error: unknown) => {
      if (error instanceof SpendCapReachedError) throw error;
      return recordFailureOf({ embeddings, sourceId: source.sourceId, error, clock });
    },
  );
  if (embeddedChunks === null) return;
  const chunks: EmbeddedChunkVector[] = embeddedChunks.map(({ chunk, vector }) => ({ chunkIndex: chunk.chunkIndex, vector }));
  await embeddings.saveEmbeddings({ model: embedder.model, sourceId: source.sourceId, chunks });
}

export async function backfillSourceVectors({
  embeddings,
  embedder,
  pause,
  clock,
}: {
  embeddings: EmbeddingBackfill;
  embedder: Embedder;
  pause: Pause;
  clock: Clock;
}): Promise<number> {
  const sources = await embeddings.unembeddedSources({ limit: SOURCE_BACKFILL_SOURCES_PER_ALARM, now: clock.now() });
  await sources.reduce<Promise<void>>(async (previous, source) => {
    await previous;
    await embedSourceOrRecordFailure({ embeddings, source, embedder, pause, clock });
  }, Promise.resolve());
  return sources.length;
}

async function scanFrom({
  vectorIndex,
  boxScope,
  model,
  query,
  afterChunkId,
  bestBySource,
  deadline,
}: {
  vectorIndex: VectorIndex;
  boxScope: BoxScope;
  model: string;
  query: Int8Array;
  afterChunkId: string;
  bestBySource: Map<string, number>;
  deadline: Deadline;
}): Promise<void> {
  assertWithinDeadline({ deadline });
  const page: IndexedChunk[] = await vectorIndex.scanPage({ boxScope, model, afterChunkId });
  page.forEach(({ sourceId, vector }) => {
    const stored = decodeQuantizedVector({ encoded: vector });
    if (stored.length !== query.length) throw new Error('Query vector size differs from the stored vectors');
    const similarity = similarityAt({ values: stored, offset: 0, query });
    const best = bestBySource.get(sourceId);
    if (best === undefined || similarity > best) bestBySource.set(sourceId, similarity);
  });
  const lastRow = page.at(-1);
  const hasMorePages = lastRow !== undefined && page.length === VECTOR_SCAN_PAGE_ROWS;
  if (!hasMorePages) return;
  return scanFrom({ vectorIndex, boxScope, model, query, afterChunkId: lastRow.chunkId, bestBySource, deadline });
}

export async function vectorSourceIds({
  vectorIndex,
  boxScope,
  embedder,
  query,
  limit,
  cache,
  budgetMilliseconds = VECTOR_LEG_TIME_BUDGET_MS,
  clock,
  cacheByteBudget = VECTOR_CACHE_BYTE_BUDGET,
}: {
  vectorIndex: VectorIndex;
  boxScope: BoxScope;
  embedder: Embedder;
  query: string;
  limit: number;
  cache: SourceVectorCache;
  budgetMilliseconds?: number;
  clock: Clock;
  cacheByteBudget?: number;
}): Promise<string[]> {
  const deadline = deadlineOf({ clock, budgetMilliseconds });
  const queryVector = await queryVectorOf({ embedder, cache, query });
  const quantizedQuery = quantizeVector({ vector: queryVector });
  const bestBySource = new Map<string, number>();
  const chunks = await chunkCacheOf({
    vectorIndex,
    cache,
    model: embedder.model,
    dimensions: quantizedQuery.length,
    cacheByteBudget,
    deadline,
  });
  const isCacheConsistent =
    chunks !== null &&
    (await scoreCachedChunks({ vectorIndex, boxScope, model: embedder.model, query: quantizedQuery, chunks, bestBySource, deadline }));
  if (!isCacheConsistent) {
    cache.chunks = null;
    bestBySource.clear();
    await scanFrom({
      vectorIndex,
      boxScope,
      model: embedder.model,
      query: quantizedQuery,
      afterChunkId: VECTOR_CHUNK_CURSOR_START,
      bestBySource,
      deadline,
    });
  }
  return [...bestBySource]
    .sort((left, right) => right[1] - left[1])
    .slice(0, limit)
    .map(([sourceId]) => sourceId);
}
