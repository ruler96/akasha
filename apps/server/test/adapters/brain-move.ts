import type { SqlDatabase } from '@akasha/store-sqlite';
import type { BrainMovePort, DependentBoxRow, EdgeEndpointBoxes, EntityNameRow, EntityNameTotal } from '../brain-move-port';

export function sqlBrainMoveOf({ database }: { database: SqlDatabase }): BrainMovePort {
  return {
    boxIdOf: async ({ slug }) => {
      const row = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [slug] });
      if (row === null) throw new Error(`No box ${slug}`);
      return row.id;
    },
    entityNameRows: () =>
      database.all<EntityNameRow>({
        sql: 'SELECT entity_id AS id, name, box_id AS boxId FROM entity_names ORDER BY entity_id, box_id',
        params: [],
      }),
    dependentBoxRows: ({ table, sourceId }) =>
      database.all<DependentBoxRow>({
        sql: `SELECT DISTINCT box_id AS boxId, domain, sensitivity FROM ${table} WHERE source_id = ?`,
        params: [sourceId],
      }),
    factSubjectBoxIds: async ({ sourceId }) => {
      const rows = await database.all<{ boxId: number }>({
        sql: 'SELECT e.box_id AS boxId FROM facts_unified f JOIN entity_names e ON e.entity_id = f.subject_entity_id AND e.box_id = f.box_id WHERE f.source_id = ?',
        params: [sourceId],
      });
      return rows.map((row) => row.boxId);
    },
    edgeEndpointBoxes: ({ sourceId }) =>
      database.all<EdgeEndpointBoxes>({
        sql: 'SELECT a.box_id AS fromBox, b.box_id AS toBox FROM edges_unified e JOIN entity_names a ON a.entity_id = e.from_entity_id AND a.box_id = e.box_id JOIN entity_names b ON b.entity_id = e.to_entity_id AND b.box_id = e.box_id WHERE e.source_id = ?',
        params: [sourceId],
      }),
    foreignKeyViolations: async () => (await database.all<Record<string, unknown>>({ sql: 'PRAGMA foreign_key_check', params: [] })).length,
    entityNameTotals: ({ names }) =>
      database.all<EntityNameTotal>({
        sql: `SELECT name, COUNT(*) AS total FROM entity_names WHERE name IN (${names.map(() => '?').join(', ')}) GROUP BY name ORDER BY name`,
        params: names,
      }),
    countSourcesInBox: async ({ boxSlug }) => {
      const row = await database.first<{ total: number }>({
        sql: 'SELECT COUNT(*) AS total FROM sources s JOIN boxes b ON b.id = s.box_id WHERE b.slug = ?',
        params: [boxSlug],
      });
      if (row === null) throw new Error('Count unavailable');
      return row.total;
    },
  };
}
