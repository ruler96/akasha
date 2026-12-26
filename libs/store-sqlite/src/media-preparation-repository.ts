import {
  MediaJobStatus,
  MediaPreparationStatus,
  MediaRenderer,
  MEDIA_RETRY_FAILED_MAX_JOBS,
  type InProgressPreparation,
  type LinkableMedia,
  type MediaPreparationActivity,
  type MediaPreparationRepository,
  type MediaPreparationRow,
  type PageBatchProgress,
} from '@akasha/core';
import type { SqlDatabase } from './sql-database-port';
import type { SqlStatement } from './types/sql-database.types';
import { sqlWriteOperation } from './unit-of-work';

const FAILED_JOB_KEYS_CAPPED = `SELECT source_id, sha256 FROM media_jobs WHERE status = ? ORDER BY updated_at, source_id, sha256 LIMIT ?`;

const MISSING_COUNT_MESSAGE = 'Media preparation count missing';

function mediaPreparationStatement({ sha256 }: { sha256: string }): SqlStatement {
  return {
    sql: `SELECT original_sha256 AS sha256, status AS status, attempts AS attempts, uploaded_bytes AS uploadedBytes,
        rendered_by AS renderedBy, last_error AS lastError, page_cursor AS pageCursor, pages_total AS pagesTotal,
        pages_rendered AS pagesRendered
      FROM media_preparations WHERE original_sha256 = ?`,
    params: [sha256],
  };
}

function inProgressPreparationsStatement(): SqlStatement {
  return {
    sql: `SELECT sm.source_id AS sourceId, p.pages_rendered AS pagesRendered, p.pages_total AS pagesTotal
      FROM media_preparations p JOIN source_media sm ON sm.sha256 = p.original_sha256
      WHERE p.pages_total > 0 AND p.status IN (?, ?) ORDER BY sm.source_id`,
    params: [MediaPreparationStatus.Pending, MediaPreparationStatus.Running],
  };
}

function queueMediaPreparationStatement({ sha256, at }: { sha256: string; at: string }): SqlStatement {
  return {
    sql: `INSERT OR IGNORE INTO media_preparations (original_sha256, status, attempts, uploaded_bytes, next_attempt_at, rendered_by, updated_at)
      VALUES (?, ?, 0, 0, ?, ?, ?)`,
    params: [sha256, MediaPreparationStatus.Pending, at, MediaRenderer.Server, at],
  };
}

function progressMediaPreparationStatement({
  sha256,
  status,
  attempts,
  uploadedBytes,
  nextAttemptAt,
  reason,
  batch,
  at,
}: {
  sha256: string;
  status: MediaPreparationStatus;
  attempts: number;
  uploadedBytes: number;
  nextAttemptAt: string;
  reason: string | null;
  batch: PageBatchProgress;
  at: string;
}): SqlStatement {
  return {
    sql: `UPDATE media_preparations SET status = ?, attempts = ?, uploaded_bytes = ?, next_attempt_at = ?, last_error = ?, page_cursor = ?,
      pages_total = ?, pages_rendered = ?, updated_at = ? WHERE original_sha256 = ?`,
    params: [status, attempts, uploadedBytes, nextAttemptAt, reason, batch.pageCursor, batch.pagesTotal, batch.pagesRendered, at, sha256],
  };
}

function clientRenderedMediaPreparationStatement({ sha256, at }: { sha256: string; at: string }): SqlStatement {
  return {
    sql: `INSERT INTO media_preparations (original_sha256, status, attempts, uploaded_bytes, next_attempt_at, rendered_by, updated_at)
      VALUES (?, ?, 0, 0, ?, ?, ?)
      ON CONFLICT (original_sha256) DO UPDATE SET status = excluded.status, rendered_by = excluded.rendered_by, last_error = NULL,
        updated_at = excluded.updated_at WHERE media_preparations.status != excluded.status`,
    params: [sha256, MediaPreparationStatus.Done, at, MediaRenderer.Client, at],
  };
}

function doneMediaPreparationStatement({ sha256, at }: { sha256: string; at: string }): SqlStatement {
  return {
    sql: 'UPDATE media_preparations SET status = ?, last_error = NULL, next_attempt_at = ?, updated_at = ? WHERE original_sha256 = ?',
    params: [MediaPreparationStatus.Done, at, at, sha256],
  };
}

function mediaRenditionStatement({ originalSha256, renditionSha256 }: { originalSha256: string; renditionSha256: string }): SqlStatement {
  return {
    sql: 'INSERT OR IGNORE INTO media_renditions (original_sha256, rendition_sha256) VALUES (?, ?)',
    params: [originalSha256, renditionSha256],
  };
}

function mediaRenditionsOfStatement({ originalSha256 }: { originalSha256: string }): SqlStatement {
  return {
    sql: `SELECT m.sha256 AS sha256, m.mime AS mime, m.size AS size
      FROM media_renditions r JOIN media m ON m.sha256 = r.rendition_sha256 WHERE r.original_sha256 = ? ORDER BY m.sha256`,
    params: [originalSha256],
  };
}

function sourcesLinkingMediaStatement({ sha256 }: { sha256: string }): SqlStatement {
  return { sql: 'SELECT source_id AS sourceId FROM source_media WHERE sha256 = ? ORDER BY source_id', params: [sha256] };
}

function linkedMediaOfSourceStatement({ sourceId }: { sourceId: string }): SqlStatement {
  return { sql: 'SELECT sha256 AS sha256 FROM source_media WHERE source_id = ?', params: [sourceId] };
}

function activeMediaPreparationCountStatement({ rule }: { rule: MediaPreparationActivity }): SqlStatement {
  const activityConditions = rule.steps.map((activity) =>
    activity.requiresUploadedBytes ? '(p.status = ? AND p.uploaded_bytes > 0)' : 'p.status = ?',
  );
  return {
    sql: `SELECT COUNT(*) AS count FROM media_preparations p
      WHERE EXISTS (SELECT 1 FROM media_jobs j WHERE j.sha256 = p.original_sha256 AND j.status = ?)
        AND (${activityConditions.join(' OR ')})`,
    params: [rule.jobStatus, ...rule.steps.map((activity) => activity.status)],
  };
}

function retryFailedMediaPreparationsStatement({ at, resetAttempts }: { at: string; resetAttempts: number }): SqlStatement {
  return {
    sql: `UPDATE media_preparations SET status = ?, attempts = ?, uploaded_bytes = 0, next_attempt_at = ?, last_error = NULL, updated_at = ?
      WHERE status = ? AND original_sha256 IN (SELECT sha256 FROM (${FAILED_JOB_KEYS_CAPPED}))`,
    params: [
      MediaPreparationStatus.Pending,
      resetAttempts,
      at,
      at,
      MediaPreparationStatus.Failed,
      MediaJobStatus.Failed,
      MEDIA_RETRY_FAILED_MAX_JOBS,
    ],
  };
}

export function sqlMediaPreparationRepository({ database }: { database: SqlDatabase }): MediaPreparationRepository {
  return {
    preparationOf: ({ sha256 }) => database.first<MediaPreparationRow>(mediaPreparationStatement({ sha256 })),
    activeCount: async ({ rule }) => {
      const row = await database.first<{ count: number }>(activeMediaPreparationCountStatement({ rule }));
      if (row === null) throw new Error(MISSING_COUNT_MESSAGE);
      return row.count;
    },
    linkedMediaOfSource: async ({ sourceId }) => {
      const rows = await database.all<{ sha256: string }>(linkedMediaOfSourceStatement({ sourceId }));
      return rows.map(({ sha256 }) => sha256);
    },
    sourcesLinkingMedia: async ({ sha256 }) => {
      const rows = await database.all<{ sourceId: string }>(sourcesLinkingMediaStatement({ sha256 }));
      return rows.map(({ sourceId }) => sourceId);
    },
    renditionsOf: ({ originalSha256 }) => database.all<LinkableMedia>(mediaRenditionsOfStatement({ originalSha256 })),
    inProgressPreparations: () => database.all<InProgressPreparation>(inProgressPreparationsStatement()),
    queueOperation: (request) => sqlWriteOperation({ statements: [queueMediaPreparationStatement(request)] }),
    progressOperation: (request) => sqlWriteOperation({ statements: [progressMediaPreparationStatement(request)] }),
    clientRenderedOperation: (request) => sqlWriteOperation({ statements: [clientRenderedMediaPreparationStatement(request)] }),
    doneOperation: (request) => sqlWriteOperation({ statements: [doneMediaPreparationStatement(request)] }),
    renditionOperation: (request) => sqlWriteOperation({ statements: [mediaRenditionStatement(request)] }),
    retryFailedOperation: ({ at, resetAttempts }) =>
      sqlWriteOperation({ statements: [retryFailedMediaPreparationsStatement({ at, resetAttempts })] }),
  };
}
