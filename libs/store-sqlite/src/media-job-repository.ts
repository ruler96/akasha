import {
  MEDIA_ATTENTION_LIST_LIMIT,
  MEDIA_PENDING_LIST_LIMIT,
  MEDIA_SHA256_LENGTH,
  MEDIA_UNSUPPORTED_LIST_LIMIT,
  MediaJobStatus,
  type AttentionMediaJob,
  type AwaitingAttachment,
  type DueMediaJob,
  type LinkableMedia,
  type HeldMediaJob,
  type LiveSourceReference,
  type MediaJobCount,
  type MediaJobRepository,
  type MediaJobWithMedia,
  type PendingMediaJob,
  type UnsupportedMediaJob,
} from '@akasha/core';
import { jsonInSql } from './json-in-sql';
import {
  finishMediaJobStatement,
  holdMediaJobStatement,
  linkMediaStatements,
  progressMediaJobStatement,
  requeueMediaJobStatement,
  rescheduleMediaJobStatement,
  retryFailedMediaJobsStatement,
  retryableFailedMediaJobCountStatement,
  retryMediaJobStatement,
} from './media-job-statements';
import type { SqlDatabase } from './sql-database-port';
import type { SqlParameter, SqlStatement } from './types/sql-database.types';
import { sqlWriteOperation } from './unit-of-work';

const MISSING_COUNT_MESSAGE = 'Media job count missing';

function placeholdersOf({ values }: { values: SqlParameter[] }): string {
  return values.map(() => '?').join(', ');
}

function registeredMediaRowsStatement({ sha256s }: { sha256s: string[] }): SqlStatement {
  const sha256Condition = jsonInSql({ column: 'sha256', values: sha256s });
  return {
    sql: `SELECT sha256, mime, size FROM media WHERE ${sha256Condition.sql}`,
    params: sha256Condition.params,
  };
}

function linkedSha256sStatement({ sourceId, sha256s }: { sourceId: string; sha256s: string[] }): SqlStatement {
  const sha256Condition = jsonInSql({ column: 'sha256', values: sha256s });
  return {
    sql: `SELECT sha256 FROM source_media WHERE source_id = ? AND ${sha256Condition.sql}`,
    params: [sourceId, ...sha256Condition.params],
  };
}

function liveSourcesByReferenceStatement({ externalReference }: { externalReference: string }): SqlStatement {
  return {
    sql: `SELECT id AS sourceId, domain AS domain, sensitivity AS sensitivity, box_id AS boxId FROM sources
      WHERE external_reference = ? AND superseded_by IS NULL`,
    params: [externalReference],
  };
}

export function dueMediaJobStatement({ at, limit }: { at: string; limit: number }): SqlStatement {
  return {
    sql: `SELECT j.source_id AS sourceId, j.sha256 AS sha256, m.mime AS mime, m.size AS size, j.attempts AS attempts
      FROM media_jobs j JOIN media m ON m.sha256 = j.sha256
      WHERE j.status = ? AND j.next_attempt_at <= ? ORDER BY j.next_attempt_at LIMIT ?`,
    params: [MediaJobStatus.Pending, at, limit],
  };
}

function nextMediaJobAttemptStatement(): SqlStatement {
  return {
    sql: 'SELECT MIN(next_attempt_at) AS nextAttemptAt FROM media_jobs WHERE status = ?',
    params: [MediaJobStatus.Pending],
  };
}

function mediaJobCountsStatement(): SqlStatement {
  return { sql: 'SELECT status AS status, COUNT(*) AS count FROM media_jobs GROUP BY status', params: [] };
}

function attentionWhereOf({ statuses }: { statuses: MediaJobStatus[] }): string {
  return `(j.status IN (${placeholdersOf({ values: statuses })}) OR (j.status = ? AND j.last_error IS NOT NULL))`;
}

function attentionMediaJobsStatement({ statuses, offset }: { statuses: MediaJobStatus[]; offset: number }): SqlStatement {
  return {
    sql: `SELECT j.source_id AS sourceId, j.sha256 AS sha256, m.mime AS mime, m.size AS size, j.status AS status, j.last_error AS reason
      FROM media_jobs j JOIN media m ON m.sha256 = j.sha256
      WHERE ${attentionWhereOf({ statuses })} ORDER BY j.source_id, j.sha256 LIMIT ? OFFSET ?`,
    params: [...statuses, MediaJobStatus.Rendered, MEDIA_ATTENTION_LIST_LIMIT, offset],
  };
}

function attentionMediaJobCountStatement({ statuses }: { statuses: MediaJobStatus[] }): SqlStatement {
  return {
    sql: `SELECT COUNT(*) AS count FROM media_jobs j WHERE ${attentionWhereOf({ statuses })}`,
    params: [...statuses, MediaJobStatus.Rendered],
  };
}

function pendingMediaJobsStatement({ offset }: { offset: number }): SqlStatement {
  return {
    sql: `SELECT j.source_id AS sourceId, j.sha256 AS sha256, m.mime AS mime, m.size AS size, j.last_error AS reason, j.next_attempt_at AS nextAttemptAt
      FROM media_jobs j JOIN media m ON m.sha256 = j.sha256
      WHERE j.status = ? ORDER BY j.source_id, j.sha256 LIMIT ? OFFSET ?`,
    params: [MediaJobStatus.Pending, MEDIA_PENDING_LIST_LIMIT, offset],
  };
}

function pendingMediaJobCountStatement(): SqlStatement {
  return { sql: 'SELECT COUNT(*) AS count FROM media_jobs WHERE status = ?', params: [MediaJobStatus.Pending] };
}

function unsupportedMediaJobsStatement({ offset }: { offset: number }): SqlStatement {
  return {
    sql: `SELECT j.source_id AS sourceId, j.sha256 AS sha256, m.mime AS mime, m.size AS size, j.last_error AS lastError
      FROM media_jobs j JOIN media m ON m.sha256 = j.sha256
      WHERE j.status = ? ORDER BY j.source_id, j.sha256 LIMIT ? OFFSET ?`,
    params: [MediaJobStatus.Unsupported, MEDIA_UNSUPPORTED_LIST_LIMIT, offset],
  };
}

function unsupportedMediaJobCountStatement(): SqlStatement {
  return { sql: 'SELECT COUNT(*) AS count FROM media_jobs WHERE status = ?', params: [MediaJobStatus.Unsupported] };
}

const AWAITING_POINTERS_SQL = `SELECT p.sourceId AS sourceId, p.sha256 AS sha256
  FROM (SELECT q.source_id AS sourceId, substr(q.text, length(?) + 1, ?) AS sha256
    FROM enrichment_queue q JOIN sources s ON s.id = q.source_id
    WHERE s.superseded_by IS NULL AND substr(q.text, 1, length(?)) = ?) p
  WHERE length(p.sha256) = ? AND p.sha256 NOT GLOB '*[^0-9a-f]*'
    AND NOT EXISTS (SELECT 1 FROM source_media m WHERE m.source_id = p.sourceId AND m.sha256 = p.sha256)`;

function awaitingPointerParamsOf({ pointerPrefix }: { pointerPrefix: string }): SqlParameter[] {
  return [pointerPrefix, MEDIA_SHA256_LENGTH, pointerPrefix, pointerPrefix, MEDIA_SHA256_LENGTH];
}

function awaitingAttachmentStatement({ pointerPrefix, offset }: { pointerPrefix: string; offset: number }): SqlStatement {
  return {
    sql: `${AWAITING_POINTERS_SQL} ORDER BY p.sourceId, p.sha256 LIMIT ? OFFSET ?`,
    params: [...awaitingPointerParamsOf({ pointerPrefix }), MEDIA_ATTENTION_LIST_LIMIT, offset],
  };
}

function awaitingAttachmentCountStatement({ pointerPrefix }: { pointerPrefix: string }): SqlStatement {
  return {
    sql: `SELECT COUNT(*) AS count FROM (${AWAITING_POINTERS_SQL})`,
    params: awaitingPointerParamsOf({ pointerPrefix }),
  };
}

function heldMediaJobsStatement({ sourceIds }: { sourceIds: string[] }): SqlStatement {
  const sourceIdCondition = jsonInSql({ column: 'source_id', values: sourceIds });
  return {
    sql: `SELECT source_id AS sourceId, sha256 AS sha256, attempts AS attempts, held_text AS heldText, held_decision AS heldDecision
      FROM media_jobs WHERE status = ? AND ${sourceIdCondition.sql}`,
    params: [MediaJobStatus.Held, ...sourceIdCondition.params],
  };
}

function mediaJobStatusStatement({ sourceId, sha256 }: { sourceId: string; sha256: string }): SqlStatement {
  return { sql: 'SELECT status AS status FROM media_jobs WHERE source_id = ? AND sha256 = ?', params: [sourceId, sha256] };
}

function renderedMediaJobStatement({
  sourceId,
  sha256,
  at,
  note,
}: {
  sourceId: string;
  sha256: string;
  at: string;
  note: string | null;
}): SqlStatement {
  return {
    sql: 'UPDATE media_jobs SET status = ?, last_error = ?, updated_at = ? WHERE source_id = ? AND sha256 = ?',
    params: [MediaJobStatus.Rendered, note, at, sourceId, sha256],
  };
}

function failPendingMediaJobsStatement({
  sha256,
  attempts,
  reason,
  at,
}: {
  sha256: string;
  attempts: number;
  reason: string;
  at: string;
}): SqlStatement {
  return {
    sql: 'UPDATE media_jobs SET status = ?, attempts = ?, last_error = ?, updated_at = ? WHERE sha256 = ? AND status = ?',
    params: [MediaJobStatus.Failed, attempts, reason, at, sha256, MediaJobStatus.Pending],
  };
}

function reschedulePendingMediaJobsStatement({
  sha256,
  nextAttemptAt,
  reason,
  at,
}: {
  sha256: string;
  nextAttemptAt: string;
  reason: string | null;
  at: string;
}): SqlStatement {
  return {
    sql: 'UPDATE media_jobs SET next_attempt_at = ?, last_error = ?, updated_at = ? WHERE sha256 = ? AND status = ?',
    params: [nextAttemptAt, reason, at, sha256, MediaJobStatus.Pending],
  };
}

function mediaJobsWithStatusStatement({ status }: { status: MediaJobStatus }): SqlStatement {
  return {
    sql: `SELECT j.source_id AS sourceId, j.sha256 AS sha256, m.mime AS mime, m.size AS size
      FROM media_jobs j JOIN media m ON m.sha256 = j.sha256 WHERE j.status = ?`,
    params: [status],
  };
}

export function sqlMediaJobRepository({ database }: { database: SqlDatabase }): MediaJobRepository {
  async function countOf({ statement }: { statement: SqlStatement }): Promise<number> {
    const row = await database.first<{ count: number }>(statement);
    if (row === null) throw new Error(MISSING_COUNT_MESSAGE);
    return row.count;
  }

  return {
    registeredMedia: ({ sha256s }) => database.all<LinkableMedia>(registeredMediaRowsStatement({ sha256s })),
    linkedSha256s: async ({ sourceId, sha256s }) => {
      const rows = await database.all<{ sha256: string }>(linkedSha256sStatement({ sourceId, sha256s }));
      return rows.map(({ sha256 }) => sha256);
    },
    liveSourcesByReference: ({ externalReference }) =>
      database.all<LiveSourceReference>(liveSourcesByReferenceStatement({ externalReference })),
    dueMediaJobs: ({ at, limit }) => database.all<DueMediaJob>(dueMediaJobStatement({ at, limit })),
    nextMediaJobAttemptAt: async () => {
      const row = await database.first<{ nextAttemptAt: string | null }>(nextMediaJobAttemptStatement());
      if (row === null) throw new Error(MISSING_COUNT_MESSAGE);
      return row.nextAttemptAt;
    },
    mediaJobCounts: () => database.all<MediaJobCount>(mediaJobCountsStatement()),
    attentionMediaJobs: ({ statuses, offset }) => database.all<AttentionMediaJob>(attentionMediaJobsStatement({ statuses, offset })),
    attentionMediaJobCount: ({ statuses }) => countOf({ statement: attentionMediaJobCountStatement({ statuses }) }),
    pendingMediaJobs: ({ offset }) => database.all<PendingMediaJob>(pendingMediaJobsStatement({ offset })),
    pendingMediaJobCount: () => countOf({ statement: pendingMediaJobCountStatement() }),
    unsupportedMediaJobs: ({ offset }) => database.all<UnsupportedMediaJob>(unsupportedMediaJobsStatement({ offset })),
    unsupportedMediaJobCount: () => countOf({ statement: unsupportedMediaJobCountStatement() }),
    awaitingAttachments: ({ pointerPrefix, offset }) =>
      database.all<AwaitingAttachment>(awaitingAttachmentStatement({ pointerPrefix, offset })),
    awaitingAttachmentCount: ({ pointerPrefix }) => countOf({ statement: awaitingAttachmentCountStatement({ pointerPrefix }) }),
    heldMediaJobs: ({ sourceIds }) => database.all<HeldMediaJob>(heldMediaJobsStatement({ sourceIds })),
    mediaJobsWithStatus: ({ status }) => database.all<MediaJobWithMedia>(mediaJobsWithStatusStatement({ status })),
    retryableFailedMediaJobCount: () => countOf({ statement: retryableFailedMediaJobCountStatement() }),
    linkOperation: ({ sourceId, media, at }) => sqlWriteOperation({ statements: linkMediaStatements({ sourceId, media, at }) }),
    holdOperation: (request) => sqlWriteOperation({ statements: [holdMediaJobStatement(request)] }),
    finishOperation: (request) => sqlWriteOperation({ statements: [finishMediaJobStatement(request)] }),
    rescheduleOperation: (request) => sqlWriteOperation({ statements: [rescheduleMediaJobStatement(request)] }),
    retryOperation: (request) => sqlWriteOperation({ statements: [retryMediaJobStatement(request)] }),
    requeueOperation: (request) => sqlWriteOperation({ statements: [requeueMediaJobStatement(request)] }),
    progressOperation: (request) => sqlWriteOperation({ statements: [progressMediaJobStatement(request)] }),
    retryFailedOperation: ({ at, resetAttempts }) =>
      sqlWriteOperation({ statements: [retryFailedMediaJobsStatement({ at, resetAttempts })] }),
    failPendingOperation: (request) => sqlWriteOperation({ statements: [failPendingMediaJobsStatement(request)] }),
    reschedulePendingOperation: (request) => sqlWriteOperation({ statements: [reschedulePendingMediaJobsStatement(request)] }),
    renderedOperation: (request) => sqlWriteOperation({ statements: [renderedMediaJobStatement(request)] }),
    mediaJobStatusOf: async ({ sourceId, sha256 }) => {
      const row = await database.first<{ status: MediaJobStatus }>(mediaJobStatusStatement({ sourceId, sha256 }));
      if (row === null) return null;
      return row.status;
    },
  };
}
