import type { SqlDatabase } from './sql-database-port';
import type { SqlStatement } from './types/sql-database.types';
import { encodeVector, type EmbeddedChunkVector, type EmbeddingBackfill, type UnembeddedSource } from '@akasha/core';

const UNEMBEDDED_COUNT_FAILED_MESSAGE = 'Unembedded source count returned no row';

const UNEMBEDDED_SOURCE_CONDITION = `NOT EXISTS (SELECT 1 FROM source_chunks sc WHERE sc.source_id = s.id)
      AND NOT EXISTS (SELECT 1 FROM source_embedding_failures f WHERE f.source_id = s.id AND f.next_attempt_at > ?)`;

function unembeddedSourceExistsStatement({ now }: { now: number }): SqlStatement {
  return {
    sql: `SELECT 1 AS found FROM sources s WHERE ${UNEMBEDDED_SOURCE_CONDITION} LIMIT 1`,
    params: [now],
  };
}

function unembeddedSourceCountStatement(): SqlStatement {
  return {
    sql: 'SELECT COUNT(*) AS count FROM sources s WHERE NOT EXISTS (SELECT 1 FROM source_chunks sc WHERE sc.source_id = s.id)',
    params: [],
  };
}

function unembeddedSourcesStatement({ limit, now }: { limit: number; now: number }): SqlStatement {
  return {
    sql: `SELECT s.id AS sourceId, s.title AS title FROM sources s WHERE ${UNEMBEDDED_SOURCE_CONDITION} ORDER BY s.id LIMIT ?`,
    params: [now, limit],
  };
}

function recordFailureStatement({
  sourceId,
  attempts,
  failure,
  nextAttemptAt,
}: {
  sourceId: string;
  attempts: number;
  failure: string;
  nextAttemptAt: number;
}): SqlStatement {
  return {
    sql: 'INSERT OR REPLACE INTO source_embedding_failures (source_id, attempts, next_attempt_at, last_failure) VALUES (?, ?, ?, ?)',
    params: [sourceId, attempts, nextAttemptAt, failure],
  };
}

function clearFailureStatement({ sourceId }: { sourceId: string }): SqlStatement {
  return { sql: 'DELETE FROM source_embedding_failures WHERE source_id = ?', params: [sourceId] };
}

function insertChunkStatement({ sourceId, chunk, model }: { sourceId: string; chunk: EmbeddedChunkVector; model: string }): SqlStatement {
  return {
    sql: `INSERT INTO source_chunks (source_id, chunk_index, domain, sensitivity, box_id, model, vector)
      SELECT s.id, ?, s.domain, s.sensitivity, s.box_id, ?, ? FROM sources s WHERE s.id = ?`,
    params: [chunk.chunkIndex, model, encodeVector({ vector: chunk.vector }), sourceId],
  };
}

export function sqlEmbeddingBackfill({ database }: { database: SqlDatabase }): EmbeddingBackfill {
  return {
    hasUnembeddedSource: async ({ now }) => (await database.first<{ found: number }>(unembeddedSourceExistsStatement({ now }))) !== null,
    unembeddedSourceCount: async () => {
      const row = await database.first<{ count: number }>(unembeddedSourceCountStatement());
      if (row === null) throw new Error(UNEMBEDDED_COUNT_FAILED_MESSAGE);
      return row.count;
    },
    unembeddedSources: ({ limit, now }) => database.all<UnembeddedSource>(unembeddedSourcesStatement({ limit, now })),
    nextRetryAt: async () => {
      const row = await database.first<{ dueAt: number | null }>({
        sql: 'SELECT MIN(f.next_attempt_at) AS dueAt FROM source_embedding_failures f JOIN sources s ON s.id = f.source_id WHERE NOT EXISTS (SELECT 1 FROM source_chunks sc WHERE sc.source_id = s.id)',
        params: [],
      });
      if (row === null) return null;
      return row.dueAt;
    },
    sourceText: async ({ sourceId }) => {
      const row = await database.first<{ text: string | null }>({
        sql: 'SELECT text FROM enrichment_queue WHERE source_id = ?',
        params: [sourceId],
      });
      if (row === null) return null;
      return row.text;
    },
    failureAttempts: async ({ sourceId }) => {
      const row = await database.first<{ attempts: number }>({
        sql: 'SELECT attempts FROM source_embedding_failures WHERE source_id = ?',
        params: [sourceId],
      });
      if (row === null) return null;
      return row.attempts;
    },
    recordFailure: ({ sourceId, attempts, failure, nextAttemptAt }) =>
      database.transaction([recordFailureStatement({ sourceId, attempts, failure, nextAttemptAt })]),
    saveEmbeddings: ({ model, sourceId, chunks }) =>
      database.transaction([
        ...chunks.map((chunk) => insertChunkStatement({ sourceId, chunk, model })),
        clearFailureStatement({ sourceId }),
      ]),
  };
}
