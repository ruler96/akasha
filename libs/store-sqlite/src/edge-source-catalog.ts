import { DATABASE_TRUE, type EdgeBacklogSource, type EdgeSourceCatalog, type EdgeSourcePlacement, type SqlDatabase } from '@akasha/core';

type BacklogSourceRow = Omit<EdgeBacklogSource, 'injectionSuspected'> & { injectionSuspected: number };

export function sqlEdgeSourceCatalog({ database }: { database: SqlDatabase }): EdgeSourceCatalog {
  return {
    placementOf: ({ sourceId }) =>
      database.first<EdgeSourcePlacement>({
        sql: 'SELECT domain, sensitivity, box_id AS boxId FROM sources WHERE id = ?',
        params: [sourceId],
      }),
    backlogSources: async () => {
      const rows = await database.all<BacklogSourceRow>({
        sql: `SELECT s.id AS sourceId, s.content_hash AS contentHash, s.sensitivity AS sensitivity, s.injection_suspected AS injectionSuspected, q.text AS text
      FROM sources s JOIN enrichment_queue q ON q.source_id = s.id ORDER BY s.ingested_at, s.id`,
        params: [],
      });
      return rows.map((row) => ({ ...row, injectionSuspected: row.injectionSuspected === DATABASE_TRUE }));
    },
  };
}
