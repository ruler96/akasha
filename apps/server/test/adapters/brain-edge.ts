import type { SqlDatabase } from '@akasha/store-sqlite';
import type { BrainEdgePort, EdgeRow } from '../brain-edge-port';

export function sqlBrainEdgeOf({ database }: { database: SqlDatabase }): BrainEdgePort {
  return {
    edgeIds: async () => {
      const rows = await database.all<{ id: number }>({ sql: 'SELECT id FROM edges_unified ORDER BY id', params: [] });
      return rows.map((row) => row.id);
    },
    edgeIdsByRelation: async ({ relation }) => {
      const rows = await database.all<{ id: number }>({ sql: 'SELECT id FROM edges_unified WHERE relation = ?', params: [relation] });
      return rows.map((row) => row.id);
    },
    edgeOf: ({ edgeId }) =>
      database.first<EdgeRow>({
        sql: 'SELECT source_id AS sourceId, from_entity_id AS fromEntityId, to_entity_id AS toEntityId, relation, valid_from AS validFrom FROM edges_unified WHERE id = ?',
        params: [edgeId],
      }),
    edgesWithoutOrigin: async () => {
      const row = await database.first<{ total: number }>({
        sql: 'SELECT COUNT(*) AS total FROM edges_unified e WHERE NOT EXISTS (SELECT 1 FROM edge_origins_unified o WHERE o.edge_id = e.id)',
        params: [],
      });
      if (row === null) throw new Error('Count unavailable');
      return row.total;
    },
    failEdgeJob: async ({ sourceId, state, lastError, updatedAt }) => {
      await database.run({
        sql: 'UPDATE edge_jobs SET state = ?, last_error = ?, updated_at = ? WHERE source_id = ?',
        params: [state, lastError, updatedAt, sourceId],
      });
    },
  };
}
