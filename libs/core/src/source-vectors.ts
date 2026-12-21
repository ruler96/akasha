import type { GrantScope } from './boxes';
import { systemClock, type Clock } from './clock';
import {
  EMBEDDING_BACKFILL_BUDGET_MILLISECONDS,
  EMBEDDING_BATCH_SIZE,
  QUERY_DIACRITICS_PATTERN,
  QUERY_SEPARATOR_PATTERN,
  QUERY_VECTOR_CACHE_CAPACITY,
  SOURCE_BACKFILL_SOURCES_PER_ALARM,
  VECTOR_CACHE_BYTE_BUDGET,
  VECTOR_CACHE_CHUNK_OVERHEAD_BYTES,
  VECTOR_LEG_TIME_BUDGET_MS,
  VECTOR_SCAN_PAGE_ROWS,
} from './constants';
import { withDeadline } from './deadline';
import type { Pause } from './pause';
import { scopeClause } from './graph-queries';
import { chunkText, decodeQuantizedVector, encodeVector, quantizeVector } from './source-chunks';
import type { SqlDatabase, SqlStatement } from './sql-database';
import { nextUtcMidnightMilliseconds, SpendCapReachedError } from './spend-ledger';

export type Embedder = { model: string; embed: (input: { texts: string[] }) => Promise<number[][]> };

type UnembeddedSource = { sourceId: string; title: string; domain: string; sensitivity: string; boxId: number };

type SourceText = { text: string | null };

type ChunkToStore = { source: UnembeddedSource; chunkIndex: number; text: string };

type ScannedChunk = { rowId: number; sourceId: string; vector: string };

const VECTOR_SCAN_BUDGET_EXCEEDED_MESSAGE = 'The vector scan exceeded its time budget';
const UNEMBEDDED_COUNT_FAILED_MESSAGE = 'Unembedded source count returned no row';

export type ChunkVectorCache = {
  fingerprint: string;
  dimensions: number;
  values: Int8Array;
  sourceIds: string[];
  slotByRowId: Map<number, number>;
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
  const [vector] = await embedder.embed({ texts: [query] });
  if (vector === undefined) throw new Error('Embedder answered no query vector');
  cache.queryVectors.set(key, vector);
  const [oldestKey] = cache.queryVectors.keys();
  if (cache.queryVectors.size > cache.queryCapacity && oldestKey !== undefined) cache.queryVectors.delete(oldestKey);
  return vector;
}

function unembeddedSourceExistsStatement(): SqlStatement {
  return {
    sql: 'SELECT 1 AS found FROM sources s WHERE NOT EXISTS (SELECT 1 FROM source_chunks sc WHERE sc.source_id = s.id) LIMIT 1',
    params: [],
  };
}

function unembeddedSourceCountStatement(): SqlStatement {
  return {
    sql: 'SELECT COUNT(*) AS count FROM sources s WHERE NOT EXISTS (SELECT 1 FROM source_chunks sc WHERE sc.source_id = s.id)',
    params: [],
  };
}

function unembeddedSourcesStatement({ limit }: { limit: number }): SqlStatement {
  return {
    sql: `SELECT s.id AS sourceId, s.title AS title, s.domain AS domain, s.sensitivity AS sensitivity, s.box_id AS boxId
      FROM sources s WHERE NOT EXISTS (SELECT 1 FROM source_chunks sc WHERE sc.source_id = s.id) ORDER BY s.id LIMIT ?`,
    params: [limit],
  };
}

function sourceTextStatement({ sourceId }: { sourceId: string }): SqlStatement {
  return { sql: 'SELECT text FROM enrichment_queue WHERE source_id = ?', params: [sourceId] };
}

function insertChunkStatement({ chunk, model, vector }: { chunk: ChunkToStore; model: string; vector: number[] }): SqlStatement {
  return {
    sql: 'INSERT INTO source_chunks (source_id, chunk_index, domain, sensitivity, box_id, model, vector) VALUES (?, ?, ?, ?, ?, ?, ?)',
    params: [
      chunk.source.sourceId,
      chunk.chunkIndex,
      chunk.source.domain,
      chunk.source.sensitivity,
      chunk.source.boxId,
      model,
      encodeVector({ vector }),
    ],
  };
}

function scanPageStatement({ scope, model, afterRowId }: { scope: GrantScope; model: string; afterRowId: number }): SqlStatement {
  const visibility = scopeClause({ scope, prefix: 'sc.' });
  return {
    sql: `SELECT sc.rowid AS rowId, sc.source_id AS sourceId, sc.vector AS vector FROM source_chunks sc
      WHERE sc.model = ? AND sc.rowid > ?${visibility.sql} ORDER BY sc.rowid LIMIT ?`,
    params: [model, afterRowId, ...visibility.params, VECTOR_SCAN_PAGE_ROWS],
  };
}

function fingerprintStatement({ model }: { model: string }): SqlStatement {
  return {
    sql: 'SELECT COUNT(*) AS count, COALESCE(MAX(rowid), 0) AS newest, COALESCE(SUM(rowid), 0) AS total FROM source_chunks WHERE model = ?',
    params: [model],
  };
}

function visibleRowIdsStatement({ scope, model }: { scope: GrantScope; model: string }): SqlStatement {
  const visibility = scopeClause({ scope, prefix: 'sc.' });
  return {
    sql: `SELECT json_group_array(json_array(sc.rowid, sc.source_id)) AS rows FROM source_chunks sc WHERE sc.model = ?${visibility.sql}`,
    params: [model, ...visibility.params],
  };
}

function loadPageStatement({ model, afterRowId }: { model: string; afterRowId: number }): SqlStatement {
  return {
    sql: 'SELECT rowid AS rowId, source_id AS sourceId, vector AS vector FROM source_chunks WHERE model = ? AND rowid > ? ORDER BY rowid LIMIT ?',
    params: [model, afterRowId, VECTOR_SCAN_PAGE_ROWS],
  };
}

type Fingerprint = { count: number; newest: number; total: number };

async function fingerprintOf({ database, model }: { database: SqlDatabase; model: string }): Promise<{ key: string; count: number }> {
  const row = await database.first<Fingerprint>(fingerprintStatement({ model }));
  if (row === null) throw new Error('Chunk count returned no row');
  return { key: `${model}:${row.count}:${row.newest}:${row.total}`, count: row.count };
}

type Deadline = { at: number; clock: Clock };

function deadlineOf({ clock, budgetMilliseconds }: { clock: Clock; budgetMilliseconds: number }): Deadline {
  return { at: clock.now() + budgetMilliseconds, clock };
}

function assertWithinDeadline({ deadline }: { deadline: Deadline }): void {
  if (deadline.clock.now() >= deadline.at) throw new Error(VECTOR_SCAN_BUDGET_EXCEEDED_MESSAGE);
}

async function loadPagesInto({
  database,
  model,
  chunks,
  afterRowId,
  deadline,
}: {
  database: SqlDatabase;
  model: string;
  chunks: ChunkVectorCache;
  afterRowId: number;
  deadline: Deadline;
}): Promise<void> {
  assertWithinDeadline({ deadline });
  const page = await database.all<ScannedChunk>(loadPageStatement({ model, afterRowId }));
  page.forEach(({ rowId, sourceId, vector }) => {
    const slot = chunks.sourceIds.length;
    const decoded = decodeQuantizedVector({ encoded: vector });
    if (decoded.length !== chunks.dimensions) throw new Error('Query vector size differs from the stored vectors');
    chunks.values.set(decoded, slot * chunks.dimensions);
    chunks.sourceIds.push(sourceId);
    chunks.slotByRowId.set(rowId, slot);
  });
  const lastRow = page.at(-1);
  const hasMorePages = lastRow !== undefined && page.length === VECTOR_SCAN_PAGE_ROWS;
  if (!hasMorePages) return;
  return loadPagesInto({ database, model, chunks, afterRowId: lastRow.rowId, deadline });
}

async function loadChunkCache({
  database,
  cache,
  model,
  fingerprint,
  count,
  dimensions,
  deadline,
}: {
  database: SqlDatabase;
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
    slotByRowId: new Map(),
  };
  await loadPagesInto({ database, model, chunks, afterRowId: 0, deadline });
  if (chunks.sourceIds.length !== count) throw new Error('Chunks changed while the cache was loading');
  if (cache.generation === generation) cache.chunks = chunks;
  return chunks;
}

async function chunkCacheOf({
  database,
  cache,
  model,
  dimensions,
  cacheByteBudget,
  deadline,
}: {
  database: SqlDatabase;
  cache: SourceVectorCache;
  model: string;
  dimensions: number;
  cacheByteBudget: number;
  deadline: Deadline;
}): Promise<ChunkVectorCache | null> {
  const { key, count } = await fingerprintOf({ database, model });
  if (cache.chunks !== null && cache.chunks.fingerprint === key && cache.chunks.dimensions === dimensions) return cache.chunks;
  cache.chunks = null;
  if (count * (dimensions + VECTOR_CACHE_CHUNK_OVERHEAD_BYTES) > cacheByteBudget) return null;
  if (cache.loading === null || cache.loading.fingerprint !== key) {
    const loading = loadChunkCache({ database, cache, model, fingerprint: key, count, dimensions, deadline }).finally(() => {
      if (cache.loading?.chunks === tracked) cache.loading = null;
    });
    const tracked = loading;
    cache.loading = { fingerprint: key, chunks: tracked };
  }
  return cache.loading.chunks;
}

async function scoreCachedChunks({
  database,
  scope,
  model,
  query,
  chunks,
  bestBySource,
  deadline,
}: {
  database: SqlDatabase;
  scope: GrantScope;
  model: string;
  query: Int8Array;
  chunks: ChunkVectorCache;
  bestBySource: Map<string, number>;
  deadline: Deadline;
}): Promise<boolean> {
  assertWithinDeadline({ deadline });
  const [row] = await database.all<{ rows: string }>(visibleRowIdsStatement({ scope, model }));
  if (row === undefined) throw new Error('Visible chunk count returned no row');
  const visibleRows = JSON.parse(row.rows) as Array<[number, string]>;
  const isConsistent = visibleRows.every(([rowId, sourceId]) => {
    const slot = chunks.slotByRowId.get(rowId);
    return slot !== undefined && chunks.sourceIds[slot] === sourceId;
  });
  if (!isConsistent) return false;
  visibleRows.forEach(([rowId, sourceId]) => {
    const slot = chunks.slotByRowId.get(rowId);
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

function fullTextOf({ rows }: { rows: SourceText[] }): string {
  const [row] = rows;
  if (row === undefined) return '';
  if (row.text === null) return '';
  return row.text;
}

async function chunksOf({ database, source }: { database: SqlDatabase; source: UnembeddedSource }): Promise<ChunkToStore[]> {
  const fullText = fullTextOf({ rows: await database.all<SourceText>(sourceTextStatement({ sourceId: source.sourceId })) });
  const texts = chunkText({ text: `${source.title}\n${fullText}` });
  return texts.map((text, chunkIndex) => ({ source, chunkIndex, text }));
}

function batchesOf({ chunks }: { chunks: ChunkToStore[] }): ChunkToStore[][] {
  return Array.from({ length: Math.ceil(chunks.length / EMBEDDING_BATCH_SIZE) }, (_, index) =>
    chunks.slice(index * EMBEDDING_BATCH_SIZE, (index + 1) * EMBEDDING_BATCH_SIZE),
  );
}

function vectorAt({ vectors, index }: { vectors: number[][]; index: number }): number[] {
  const vector = vectors[index];
  if (vector === undefined) throw new Error('Embedder answered fewer vectors than texts');
  return vector;
}

export async function hasUnembeddedSources({ database }: { database: SqlDatabase }): Promise<boolean> {
  const row = await database.first<{ found: number }>(unembeddedSourceExistsStatement());
  return row !== null;
}

export async function unembeddedSourceCount({ database }: { database: SqlDatabase }): Promise<number> {
  const row = await database.first<{ count: number }>(unembeddedSourceCountStatement());
  if (row === null) throw new Error(UNEMBEDDED_COUNT_FAILED_MESSAGE);
  return row.count;
}

export enum BackfillStatus {
  Embedded = 'Embedded',
  Deferred = 'Deferred',
}

export type BackfillOutcome =
  { status: BackfillStatus.Embedded; embeddedCount: number } | { status: BackfillStatus.Deferred; resumeAtMilliseconds: number };

export async function backfillSourceVectorsUnlessCapped({
  database,
  embedder,
  clock,
  pause,
}: {
  database: SqlDatabase;
  embedder: Embedder;
  clock: Clock;
  pause: Pause;
}): Promise<BackfillOutcome> {
  try {
    const embeddedCount = await backfillSourceVectors({ database, embedder, pause });
    return { status: BackfillStatus.Embedded, embeddedCount };
  } catch (error) {
    if (!(error instanceof SpendCapReachedError)) throw error;
    return { status: BackfillStatus.Deferred, resumeAtMilliseconds: nextUtcMidnightMilliseconds({ milliseconds: clock.now() }) };
  }
}

export async function backfillSourceVectors({
  database,
  embedder,
  pause,
}: {
  database: SqlDatabase;
  embedder: Embedder;
  pause: Pause;
}): Promise<number> {
  const sources = await database.all<UnembeddedSource>(unembeddedSourcesStatement({ limit: SOURCE_BACKFILL_SOURCES_PER_ALARM }));
  const chunks = (await Promise.all(sources.map((source) => chunksOf({ database, source })))).flat();
  const embeddedBatches = await withDeadline({
    work: Promise.all(
      batchesOf({ chunks }).map(async (batch) => {
        const vectors = await embedder.embed({ texts: batch.map(({ text }) => text) });
        return batch.map((chunk, index) => ({ chunk, vector: vectorAt({ vectors, index }) }));
      }),
    ),
    budgetMilliseconds: EMBEDDING_BACKFILL_BUDGET_MILLISECONDS,
    pause,
  });
  await database.transaction(
    embeddedBatches.flat().map(({ chunk, vector }) => insertChunkStatement({ chunk, model: embedder.model, vector })),
  );
  return sources.length;
}

async function scanFrom({
  database,
  scope,
  model,
  query,
  afterRowId,
  bestBySource,
  deadline,
}: {
  database: SqlDatabase;
  scope: GrantScope;
  model: string;
  query: Int8Array;
  afterRowId: number;
  bestBySource: Map<string, number>;
  deadline: Deadline;
}): Promise<void> {
  assertWithinDeadline({ deadline });
  const page = await database.all<ScannedChunk>(scanPageStatement({ scope, model, afterRowId }));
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
  return scanFrom({ database, scope, model, query, afterRowId: lastRow.rowId, bestBySource, deadline });
}

export async function vectorSourceIds({
  database,
  scope,
  embedder,
  query,
  limit,
  cache,
  budgetMilliseconds = VECTOR_LEG_TIME_BUDGET_MS,
  clock = systemClock,
  cacheByteBudget = VECTOR_CACHE_BYTE_BUDGET,
}: {
  database: SqlDatabase;
  scope: GrantScope;
  embedder: Embedder;
  query: string;
  limit: number;
  cache: SourceVectorCache;
  budgetMilliseconds?: number;
  clock?: Clock;
  cacheByteBudget?: number;
}): Promise<string[]> {
  const deadline = deadlineOf({ clock, budgetMilliseconds });
  const queryVector = await queryVectorOf({ embedder, cache, query });
  const quantizedQuery = quantizeVector({ vector: queryVector });
  const bestBySource = new Map<string, number>();
  const chunks = await chunkCacheOf({
    database,
    cache,
    model: embedder.model,
    dimensions: quantizedQuery.length,
    cacheByteBudget,
    deadline,
  });
  const isCacheConsistent =
    chunks !== null &&
    (await scoreCachedChunks({ database, scope, model: embedder.model, query: quantizedQuery, chunks, bestBySource, deadline }));
  if (!isCacheConsistent) {
    cache.chunks = null;
    bestBySource.clear();
    await scanFrom({ database, scope, model: embedder.model, query: quantizedQuery, afterRowId: 0, bestBySource, deadline });
  }
  return [...bestBySource]
    .sort((left, right) => right[1] - left[1])
    .slice(0, limit)
    .map(([sourceId]) => sourceId);
}
