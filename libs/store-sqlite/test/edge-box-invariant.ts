import { expect } from 'vitest';
import type { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';

const CROSS_BOX_ROWS_SQL = `SELECT
  (SELECT COUNT(*) FROM edge_origins_unified o JOIN edges_unified e ON e.id = o.edge_id JOIN sources s ON s.id = o.source_id WHERE s.box_id <> e.box_id)
  + (SELECT COUNT(*) FROM edges_unified e JOIN sources s ON s.id = e.source_id WHERE s.box_id <> e.box_id) AS total`;

const UNIFIED_EDGES_TABLE_SQL = "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'edges_unified'";

export async function expectNoOriginAcrossBoxes({ database }: { database: NodeSqliteDatabase }): Promise<void> {
  const table = await database.first<{ name: string }>({ sql: UNIFIED_EDGES_TABLE_SQL, params: [] });
  if (table === null) return;
  const row = await database.first<{ total: number }>({ sql: CROSS_BOX_ROWS_SQL, params: [] });
  if (row === null) throw new Error('Cross-box count returned no row');
  expect(row.total).toBe(0);
}
