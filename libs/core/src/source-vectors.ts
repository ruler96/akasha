import type { GrantScope } from './boxes';
import {
  EMBEDDING_BATCH_SIZE,
  QUERY_DIACRITICS_PATTERN,
  QUERY_SEPARATOR_PATTERN,
  QUERY_VECTOR_CACHE_CAPACITY,
  SOURCE_BACKFILL_SOURCES_PER_ALARM,
} from './constants';
import { scopeClause } from './graph-queries';
import { chunkText, decodeVector, encodeVector, normalizedVector } from './source-chunks';
import type { SqlDatabase, SqlStatement } from './sql-database';

export type Embedder = { model: string; embed: (input: { texts: string[] }) => Promise<number[][]> };

type UnembeddedSource = { sourceId: string; title: string; domain: string; sensitivity: string; boxId: number };

type SourceText = { text: string | null };

type ChunkToStore = { source: UnembeddedSource; chunkIndex: number; text: string };

type StoredChunk = { rowId: number; sourceId: string; vector: string };

type Fingerprint = { count: number; newest: number; total: number };

type ChunkSlot = { index: number; sourceId: string };

export type ChunkMatrix = {
  fingerprint: string;
  dimensions: number;
  values: Float32Array;
  slotByRowId: Map<number, ChunkSlot>;
};

export type SourceVectorCache = {
  matrix: ChunkMatrix | null;
  queryVectors: Map<string, number[]>;
  queryCapacity: number;
};

export function createSourceVectorCache({
  queryCapacity = QUERY_VECTOR_CACHE_CAPACITY,
}: { queryCapacity?: number } = {}): SourceVectorCache {
  return { matrix: null, queryVectors: new Map(), queryCapacity };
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

function fingerprintStatement({ model }: { model: string }): SqlStatement {
  return {
    sql: 'SELECT COUNT(*) AS count, COALESCE(MAX(rowid), 0) AS newest, COALESCE(SUM(rowid), 0) AS total FROM source_chunks WHERE model = ?',
    params: [model],
  };
}

function storedChunksStatement({ model }: { model: string }): SqlStatement {
  return {
    sql: 'SELECT rowid AS rowId, source_id AS sourceId, vector FROM source_chunks WHERE model = ? ORDER BY rowid',
    params: [model],
  };
}

function visibleRowIdsStatement({ scope, model }: { scope: GrantScope; model: string }): SqlStatement {
  const visibility = scopeClause({ scope, prefix: 'sc.' });
  return {
    sql: `SELECT sc.rowid AS rowId FROM source_chunks sc WHERE sc.model = ?${visibility.sql}`,
    params: [model, ...visibility.params],
  };
}

function fingerprintOf({ fingerprint }: { fingerprint: Fingerprint | null }): string {
  if (fingerprint === null) throw new Error('Chunk count returned no row');
  return `${fingerprint.count}:${fingerprint.newest}:${fingerprint.total}`;
}

function matrixFrom({ fingerprint, chunks }: { fingerprint: string; chunks: StoredChunk[] }): ChunkMatrix {
  const decoded = chunks.map(({ vector }) => decodeVector({ encoded: vector }));
  const [first] = decoded;
  const dimensions = first === undefined ? 0 : first.length;
  const values = new Float32Array(decoded.length * dimensions);
  decoded.forEach((vector, index) => values.set(vector, index * dimensions));
  const slotByRowId = new Map(chunks.map(({ rowId, sourceId }, index) => [rowId, { index, sourceId }]));
  return { fingerprint, dimensions, values, slotByRowId };
}

async function matrixOf({
  database,
  cache,
  model,
}: {
  database: SqlDatabase;
  cache: SourceVectorCache;
  model: string;
}): Promise<ChunkMatrix> {
  const fingerprint = fingerprintOf({
    fingerprint: await database.first<Fingerprint>(fingerprintStatement({ model })),
  });
  if (cache.matrix !== null && cache.matrix.fingerprint === fingerprint) return cache.matrix;
  const chunks = await database.all<StoredChunk>(storedChunksStatement({ model }));
  const matrix = matrixFrom({ fingerprint, chunks });
  cache.matrix = matrix;
  return matrix;
}

function valueAt({ values, index }: { values: Float32Array; index: number }): number {
  const value = values[index];
  if (value === undefined) throw new Error('Index out of range');
  return value;
}

function dotProductAt({ values, offset, query }: { values: Float32Array; offset: number; query: Float32Array }): number {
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

export async function backfillSourceVectors({ database, embedder }: { database: SqlDatabase; embedder: Embedder }): Promise<number> {
  const sources = await database.all<UnembeddedSource>(unembeddedSourcesStatement({ limit: SOURCE_BACKFILL_SOURCES_PER_ALARM }));
  const chunks = (await Promise.all(sources.map((source) => chunksOf({ database, source })))).flat();
  const embeddedBatches = await Promise.all(
    batchesOf({ chunks }).map(async (batch) => {
      const vectors = await embedder.embed({ texts: batch.map(({ text }) => text) });
      return batch.map((chunk, index) => ({ chunk, vector: vectorAt({ vectors, index }) }));
    }),
  );
  await database.transaction(
    embeddedBatches.flat().map(({ chunk, vector }) => insertChunkStatement({ chunk, model: embedder.model, vector })),
  );
  return sources.length;
}

export async function vectorSourceIds({
  database,
  scope,
  embedder,
  query,
  limit,
  cache,
}: {
  database: SqlDatabase;
  scope: GrantScope;
  embedder: Embedder;
  query: string;
  limit: number;
  cache: SourceVectorCache;
}): Promise<string[]> {
  const queryVector = await queryVectorOf({ embedder, cache, query });
  const matrix = await matrixOf({ database, cache, model: embedder.model });
  const unitQuery = normalizedVector({ vector: queryVector });
  const hasStoredVectors = matrix.slotByRowId.size > 0;
  const sizesDiffer = unitQuery.length !== matrix.dimensions;
  if (hasStoredVectors && sizesDiffer) throw new Error('Query vector size differs from the stored vectors');
  const visibleRows = await database.all<{ rowId: number }>(visibleRowIdsStatement({ scope, model: embedder.model }));
  const bestBySource = new Map<string, number>();
  visibleRows.forEach(({ rowId }) => {
    const slot = matrix.slotByRowId.get(rowId);
    if (slot === undefined) return;
    const similarity = dotProductAt({ values: matrix.values, offset: slot.index * matrix.dimensions, query: unitQuery });
    const best = bestBySource.get(slot.sourceId);
    if (best === undefined || similarity > best) bestBySource.set(slot.sourceId, similarity);
  });
  return [...bestBySource]
    .sort((left, right) => right[1] - left[1])
    .slice(0, limit)
    .map(([sourceId]) => sourceId);
}
