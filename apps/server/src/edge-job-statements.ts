import type { SqlStatement } from '@akasha/core';

export function edgeSourcePlacementStatement({ sourceId }: { sourceId: string }): SqlStatement {
  return {
    sql: 'SELECT domain, sensitivity, box_id AS boxId FROM sources WHERE id = ?',
    params: [sourceId],
  };
}

export function edgeBacklogSourcesStatement(): SqlStatement {
  return {
    sql: `SELECT s.id AS sourceId, s.content_hash AS contentHash, s.sensitivity AS sensitivity, s.injection_suspected AS injectionSuspected, q.text AS text
      FROM sources s JOIN enrichment_queue q ON q.source_id = s.id ORDER BY s.ingested_at, s.id`,
    params: [],
  };
}
