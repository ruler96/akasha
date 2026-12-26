export function splitSiblingsStatement({ parentId }: { parentId: string }): SqlStatement {
  return {
    sql: 'SELECT id AS sourceId, part_index AS partIndex FROM sources WHERE part_of_source_id = ? ORDER BY part_index',
    params: [parentId],
  };
}

export function descendantSourcesStatement({ sourceId }: { sourceId: string }): SqlStatement {
  return {
    sql: `WITH RECURSIVE descendants(id) AS (
        SELECT id FROM sources WHERE part_of_source_id = ?
        UNION SELECT s.id FROM sources s JOIN descendants d ON s.part_of_source_id = d.id
      ) SELECT id FROM descendants`,
    params: [sourceId],
  };
}
import type { SqlStatement } from './types/sql-database.types';
