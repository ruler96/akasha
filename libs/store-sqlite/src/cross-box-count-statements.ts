export function crossBoxCountsStatement(): SqlStatement {
  return {
    sql: `SELECT
  (SELECT COUNT(*) FROM edge_origins_unified o JOIN edges_unified e ON e.id = o.edge_id JOIN sources s ON s.id = o.source_id WHERE s.box_id <> e.box_id) AS originsAcrossBoxes,
  (SELECT COUNT(*) FROM edges_unified e JOIN sources s ON s.id = e.source_id WHERE s.box_id <> e.box_id) AS edgesOwnedAcrossBoxes`,
    params: [],
  };
}
import type { SqlStatement } from './types/sql-database.types';
