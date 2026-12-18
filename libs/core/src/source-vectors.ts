import type { GrantScope } from './boxes';
import { EMBEDDING_BATCH_SIZE, SOURCE_BACKFILL_SOURCES_PER_ALARM } from './constants';
import { scopeClause } from './graph-queries';
import { chunkText, decodeVector, encodeVector, quantizedSimilarity } from './source-chunks';
import type { SqlDatabase, SqlStatement } from './sql-database';

export type Embedder = { model: string; embed: (input: { texts: string[] }) => Promise<number[][]> };

type UnembeddedSource = { sourceId: string; title: string; domain: string; sensitivity: string; boxId: number };

type SourceText = { text: string | null };

type ChunkToStore = { source: UnembeddedSource; chunkIndex: number; text: string };

type StoredChunk = { sourceId: string; vector: string };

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

function visibleChunksStatement({ scope, model }: { scope: GrantScope; model: string }): SqlStatement {
  const visibility = scopeClause({ scope, prefix: 'sc.' });
  return {
    sql: `SELECT sc.source_id AS sourceId, sc.vector AS vector FROM source_chunks sc WHERE sc.model = ?${visibility.sql}`,
    params: [model, ...visibility.params],
  };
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
}: {
  database: SqlDatabase;
  scope: GrantScope;
  embedder: Embedder;
  query: string;
  limit: number;
}): Promise<string[]> {
  const [queryVector] = await embedder.embed({ texts: [query] });
  if (queryVector === undefined) throw new Error('Embedder answered no query vector');
  const queryCode = decodeVector({ encoded: encodeVector({ vector: queryVector }) });
  const stored = await database.all<StoredChunk>(visibleChunksStatement({ scope, model: embedder.model }));
  const bestBySource = new Map<string, number>();
  stored.forEach(({ sourceId, vector }) => {
    const similarity = quantizedSimilarity({ left: queryCode, right: decodeVector({ encoded: vector }) });
    const best = bestBySource.get(sourceId);
    if (best === undefined || similarity > best) bestBySource.set(sourceId, similarity);
  });
  return [...bestBySource]
    .sort((left, right) => right[1] - left[1])
    .slice(0, limit)
    .map(([sourceId]) => sourceId);
}
