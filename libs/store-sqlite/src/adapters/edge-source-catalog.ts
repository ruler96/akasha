import {
  DATABASE_TRUE,
  EvidenceKind,
  type EdgeBacklogCursor,
  type EdgeBacklogSource,
  type EdgeSourceCatalog,
  type EdgeSourcePlacement,
  type SqlDatabase,
  type SqlStatement,
} from '@akasha/core';

type BacklogSourceRow = Omit<EdgeBacklogSource, 'injectionSuspected'> & { injectionSuspected: number };

const BACKLOG_SELECT = `SELECT s.id AS sourceId, s.ingested_at AS ingestedAt, s.content_hash AS contentHash, s.sensitivity AS sensitivity, s.injection_suspected AS injectionSuspected, q.text AS text
      FROM sources s JOIN enrichment_queue q ON q.source_id = s.id`;

function firstBacklogPageOf({ limit }: { limit: number }): SqlStatement {
  return { sql: `${BACKLOG_SELECT} ORDER BY s.ingested_at, s.id LIMIT ?`, params: [limit] };
}

function nextBacklogPageOf({ after, limit }: { after: EdgeBacklogCursor; limit: number }): SqlStatement {
  return {
    sql: `${BACKLOG_SELECT} WHERE s.ingested_at > ? OR (s.ingested_at = ? AND s.id > ?) ORDER BY s.ingested_at, s.id LIMIT ?`,
    params: [after.ingestedAt, after.ingestedAt, after.sourceId, limit],
  };
}

export function sqlEdgeSourceCatalog({ database }: { database: SqlDatabase }): EdgeSourceCatalog {
  return {
    placementOf: ({ sourceId }) =>
      database.first<EdgeSourcePlacement>({
        sql: `SELECT s.domain AS domain, s.sensitivity AS sensitivity, s.box_id AS boxId,
          (SELECT MIN(d.iso_date) FROM evidence_unified d WHERE d.source_id = s.id AND d.kind = ?) AS sourceDate
          FROM sources s WHERE s.id = ?`,
        params: [EvidenceKind.Date, sourceId],
      }),
    backlogPage: async ({ after, limit }) => {
      const rows = await database.all<BacklogSourceRow>(
        after === null ? firstBacklogPageOf({ limit }) : nextBacklogPageOf({ after, limit }),
      );
      return rows.map((row) => ({ ...row, injectionSuspected: row.injectionSuspected === DATABASE_TRUE }));
    },
  };
}
