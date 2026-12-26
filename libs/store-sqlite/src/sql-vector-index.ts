import {
  VECTOR_SCAN_PAGE_ROWS,
  type ChunkFingerprint,
  type BoxScope,
  type IndexedChunk,
  type VectorIndex,
  type VisibleChunk,
} from '@akasha/core';
import { rowScopeClauseSql } from './box-scope-sql';
import type { SqlDatabase } from './sql-database-port';
import type { SqlStatement } from './types/sql-database.types';
import type { ScannedChunkRow } from './types/sql-vector-index.types';

function toIndexedChunks(rows: ScannedChunkRow[]): IndexedChunk[] {
  return rows.map(({ rowId, sourceId, vector }) => ({ chunkId: String(rowId), sourceId, vector }));
}

function fingerprintStatement({ model }: { model: string }): SqlStatement {
  return {
    sql: 'SELECT COUNT(*) AS count, COALESCE(MAX(rowid), 0) AS newest, COALESCE(SUM(rowid), 0) AS total FROM source_chunks WHERE model = ?',
    params: [model],
  };
}

function visibleRowIdsStatement({ boxScope, model }: { boxScope: BoxScope; model: string }): SqlStatement {
  const visibility = rowScopeClauseSql({ boxScope, prefix: 'sc.' });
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

function scanPageStatement({ boxScope, model, afterRowId }: { boxScope: BoxScope; model: string; afterRowId: number }): SqlStatement {
  const visibility = rowScopeClauseSql({ boxScope, prefix: 'sc.' });
  return {
    sql: `SELECT sc.rowid AS rowId, sc.source_id AS sourceId, sc.vector AS vector FROM source_chunks sc
      WHERE sc.model = ? AND sc.rowid > ?${visibility.sql} ORDER BY sc.rowid LIMIT ?`,
    params: [model, afterRowId, ...visibility.params, VECTOR_SCAN_PAGE_ROWS],
  };
}

export function sqlVectorIndex({ database }: { database: SqlDatabase }): VectorIndex {
  return {
    fingerprint: async ({ model }): Promise<ChunkFingerprint> => {
      const row = await database.first<{ count: number; newest: number; total: number }>(fingerprintStatement({ model }));
      if (row === null) throw new Error('Chunk count returned no row');
      return { count: row.count, newest: row.newest, total: row.total };
    },
    chunkPage: async ({ model, afterChunkId }) =>
      toIndexedChunks(await database.all<ScannedChunkRow>(loadPageStatement({ model, afterRowId: Number(afterChunkId) }))),
    visibleChunks: async ({ boxScope, model }): Promise<VisibleChunk[]> => {
      const [row] = await database.all<{ rows: string }>(visibleRowIdsStatement({ boxScope, model }));
      if (row === undefined) throw new Error('Visible chunk count returned no row');
      const visible = JSON.parse(row.rows) as Array<[number, string]>;
      return visible.map(([rowId, sourceId]) => ({ chunkId: String(rowId), sourceId }));
    },
    scanPage: async ({ boxScope, model, afterChunkId }) =>
      toIndexedChunks(await database.all<ScannedChunkRow>(scanPageStatement({ boxScope, model, afterRowId: Number(afterChunkId) }))),
  };
}
