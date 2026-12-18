import type { GrantScope } from './boxes';
import {
  EMBEDDING_BATCH_SIZE,
  QUERY_DIACRITICS_PATTERN,
  QUERY_SEPARATOR_PATTERN,
  QUERY_VECTOR_CACHE_CAPACITY,
  SOURCE_BACKFILL_SOURCES_PER_ALARM,
  VECTOR_LEG_TIME_BUDGET_MS,
  VECTOR_SCAN_PAGE_ROWS,
} from './constants';
import { scopeClause } from './graph-queries';
import { chunkText, decodeQuantizedVector, encodeVector, quantizeVector } from './source-chunks';
import type { SqlDatabase, SqlStatement } from './sql-database';

export type Embedder = { model: string; embed: (input: { texts: string[] }) => Promise<number[][]> };

type UnembeddedSource = { sourceId: string; title: string; domain: string; sensitivity: string; boxId: number };

type SourceText = { text: string | null };

type ChunkToStore = { source: UnembeddedSource; chunkIndex: number; text: string };

type ScannedChunk = { rowId: number; sourceId: string; vector: string };

const VECTOR_SCAN_BUDGET_EXCEEDED_MESSAGE = 'The vector scan exceeded its time budget';

export type SourceVectorCache = {
  queryVectors: Map<string, number[]>;
  queryCapacity: number;
};

export function createSourceVectorCache({
  queryCapacity = QUERY_VECTOR_CACHE_CAPACITY,
}: { queryCapacity?: number } = {}): SourceVectorCache {
  return { queryVectors: new Map(), queryCapacity };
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

function scanPageStatement({ scope, model, afterRowId }: { scope: GrantScope; model: string; afterRowId: number }): SqlStatement {
  const visibility = scopeClause({ scope, prefix: 'sc.' });
  return {
    sql: `SELECT sc.rowid AS rowId, sc.source_id AS sourceId, sc.vector AS vector FROM source_chunks sc
      WHERE sc.model = ? AND sc.rowid > ?${visibility.sql} ORDER BY sc.rowid LIMIT ?`,
    params: [model, afterRowId, ...visibility.params, VECTOR_SCAN_PAGE_ROWS],
  };
}

function valueAt({ values, index }: { values: Int8Array; index: number }): number {
  const value = values[index];
  if (value === undefined) throw new Error('Index out of range');
  return value;
}

// NB ADR 0019: the dot product runs as a plain loop, the reduce form costs about ten times more per chunk.
function similarityOf({ stored, query }: { stored: Int8Array; query: Int8Array }): number {
  if (stored.length !== query.length) throw new Error('Query vector size differs from the stored vectors');
  let total = 0;
  for (let dimension = 0; dimension < query.length; dimension += 1) {
    total += valueAt({ values: stored, index: dimension }) * valueAt({ values: query, index: dimension });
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
  deadline: number;
}): Promise<void> {
  if (Date.now() >= deadline) throw new Error(VECTOR_SCAN_BUDGET_EXCEEDED_MESSAGE);
  const page = await database.all<ScannedChunk>(scanPageStatement({ scope, model, afterRowId }));
  page.forEach(({ sourceId, vector }) => {
    const similarity = similarityOf({ stored: decodeQuantizedVector({ encoded: vector }), query });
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
}: {
  database: SqlDatabase;
  scope: GrantScope;
  embedder: Embedder;
  query: string;
  limit: number;
  cache: SourceVectorCache;
  budgetMilliseconds?: number;
}): Promise<string[]> {
  const deadline = Date.now() + budgetMilliseconds;
  const queryVector = await queryVectorOf({ embedder, cache, query });
  const bestBySource = new Map<string, number>();
  await scanFrom({
    database,
    scope,
    model: embedder.model,
    query: quantizeVector({ vector: queryVector }),
    afterRowId: 0,
    bestBySource,
    deadline,
  });
  return [...bestBySource]
    .sort((left, right) => right[1] - left[1])
    .slice(0, limit)
    .map(([sourceId]) => sourceId);
}
