import {
  MEDIA_ATTENTION_LIST_LIMIT,
  MEDIA_PENDING_LIST_LIMIT,
  MEDIA_RETRY_FAILED_MAX_JOBS,
  MEDIA_SHA256_LENGTH,
  MEDIA_UNSUPPORTED_LIST_LIMIT,
} from './constants';
import type { Domain, Sensitivity } from './contract';
import { MediaJobStatus, mediaJobStatusOf } from './media-extraction';
import { MediaPreparationStatus } from './media-preparation';
import type { SqlParameter, SqlStatement } from './sql-database';

export type LinkableMedia = { sha256: string; mime: string; size: number };

export type DueMediaJob = LinkableMedia & { sourceId: string; attempts: number };

export type MediaJobCount = { status: MediaJobStatus; count: number };

export type LiveSourceReference = { sourceId: string; domain: Domain; sensitivity: Sensitivity; boxId: number };

export type AttentionMediaJob = {
  sourceId: string;
  sha256: string;
  mime: string;
  size: number;
  status: MediaJobStatus;
  reason: string | null;
};

function placeholdersOf({ values }: { values: SqlParameter[] }): string {
  return values.map(() => '?').join(', ');
}

export function registeredMediaRowsStatement({ sha256s }: { sha256s: string[] }): SqlStatement {
  return {
    sql: `SELECT sha256, mime, size FROM media WHERE sha256 IN (${placeholdersOf({ values: sha256s })})`,
    params: sha256s,
  };
}

export function linkedSha256sStatement({ sourceId, sha256s }: { sourceId: string; sha256s: string[] }): SqlStatement {
  return {
    sql: `SELECT sha256 FROM source_media WHERE source_id = ? AND sha256 IN (${placeholdersOf({ values: sha256s })})`,
    params: [sourceId, ...sha256s],
  };
}

export function liveSourcesByReferenceStatement({ externalReference }: { externalReference: string }): SqlStatement {
  return {
    sql: `SELECT id AS sourceId, domain AS domain, sensitivity AS sensitivity, box_id AS boxId FROM sources
      WHERE external_reference = ? AND superseded_by IS NULL`,
    params: [externalReference],
  };
}

export function linkMediaStatements({ sourceId, media, at }: { sourceId: string; media: LinkableMedia[]; at: string }): SqlStatement[] {
  return media.flatMap(({ sha256, mime, size }): SqlStatement[] => [
    { sql: 'INSERT INTO source_media (source_id, sha256) VALUES (?, ?)', params: [sourceId, sha256] },
    {
      sql: 'INSERT INTO media_jobs (source_id, sha256, status, attempts, next_attempt_at, updated_at) VALUES (?, ?, ?, 0, ?, ?)',
      params: [sourceId, sha256, mediaJobStatusOf({ mime, size }), at, at],
    },
  ]);
}

export function dueMediaJobStatement({ at, limit }: { at: string; limit: number }): SqlStatement {
  return {
    sql: `SELECT j.source_id AS sourceId, j.sha256 AS sha256, m.mime AS mime, m.size AS size, j.attempts AS attempts
      FROM media_jobs j JOIN media m ON m.sha256 = j.sha256
      WHERE j.status = ? AND j.next_attempt_at <= ? ORDER BY j.next_attempt_at LIMIT ?`,
    params: [MediaJobStatus.Pending, at, limit],
  };
}

export function nextMediaJobAttemptStatement(): SqlStatement {
  return {
    sql: 'SELECT MIN(next_attempt_at) AS nextAttemptAt FROM media_jobs WHERE status = ?',
    params: [MediaJobStatus.Pending],
  };
}

export function mediaJobCountsStatement(): SqlStatement {
  return { sql: 'SELECT status AS status, COUNT(*) AS count FROM media_jobs GROUP BY status', params: [] };
}

function attentionWhereOf({ statuses }: { statuses: MediaJobStatus[] }): string {
  return `(j.status IN (${placeholdersOf({ values: statuses })}) OR (j.status = ? AND j.last_error IS NOT NULL))`;
}

export function attentionMediaJobsStatement({ statuses, offset }: { statuses: MediaJobStatus[]; offset: number }): SqlStatement {
  return {
    sql: `SELECT j.source_id AS sourceId, j.sha256 AS sha256, m.mime AS mime, m.size AS size, j.status AS status, j.last_error AS reason
      FROM media_jobs j JOIN media m ON m.sha256 = j.sha256
      WHERE ${attentionWhereOf({ statuses })} ORDER BY j.source_id, j.sha256 LIMIT ? OFFSET ?`,
    params: [...statuses, MediaJobStatus.Rendered, MEDIA_ATTENTION_LIST_LIMIT, offset],
  };
}

export function attentionMediaJobCountStatement({ statuses }: { statuses: MediaJobStatus[] }): SqlStatement {
  return {
    sql: `SELECT COUNT(*) AS count FROM media_jobs j WHERE ${attentionWhereOf({ statuses })}`,
    params: [...statuses, MediaJobStatus.Rendered],
  };
}

export type PendingMediaJob = {
  sourceId: string;
  sha256: string;
  mime: string;
  size: number;
  reason: string | null;
  nextAttemptAt: string;
};

export function pendingMediaJobsStatement({ offset }: { offset: number }): SqlStatement {
  return {
    sql: `SELECT j.source_id AS sourceId, j.sha256 AS sha256, m.mime AS mime, m.size AS size, j.last_error AS reason, j.next_attempt_at AS nextAttemptAt
      FROM media_jobs j JOIN media m ON m.sha256 = j.sha256
      WHERE j.status = ? ORDER BY j.source_id, j.sha256 LIMIT ? OFFSET ?`,
    params: [MediaJobStatus.Pending, MEDIA_PENDING_LIST_LIMIT, offset],
  };
}

export function pendingMediaJobCountStatement(): SqlStatement {
  return { sql: 'SELECT COUNT(*) AS count FROM media_jobs WHERE status = ?', params: [MediaJobStatus.Pending] };
}

export type UnsupportedMediaJob = { sourceId: string; sha256: string; mime: string; size: number; lastError: string | null };

export function unsupportedMediaJobsStatement({ offset }: { offset: number }): SqlStatement {
  return {
    sql: `SELECT j.source_id AS sourceId, j.sha256 AS sha256, m.mime AS mime, m.size AS size, j.last_error AS lastError
      FROM media_jobs j JOIN media m ON m.sha256 = j.sha256
      WHERE j.status = ? ORDER BY j.source_id, j.sha256 LIMIT ? OFFSET ?`,
    params: [MediaJobStatus.Unsupported, MEDIA_UNSUPPORTED_LIST_LIMIT, offset],
  };
}

export function unsupportedMediaJobCountStatement(): SqlStatement {
  return { sql: 'SELECT COUNT(*) AS count FROM media_jobs WHERE status = ?', params: [MediaJobStatus.Unsupported] };
}

export type AwaitingAttachment = { sourceId: string; sha256: string };

const AWAITING_POINTERS_SQL = `SELECT p.sourceId AS sourceId, p.sha256 AS sha256
  FROM (SELECT q.source_id AS sourceId, substr(q.text, length(?) + 1, ?) AS sha256
    FROM enrichment_queue q JOIN sources s ON s.id = q.source_id
    WHERE s.superseded_by IS NULL AND substr(q.text, 1, length(?)) = ?) p
  WHERE length(p.sha256) = ? AND p.sha256 NOT GLOB '*[^0-9a-f]*'
    AND NOT EXISTS (SELECT 1 FROM source_media m WHERE m.source_id = p.sourceId AND m.sha256 = p.sha256)`;

function awaitingPointerParamsOf({ pointerPrefix }: { pointerPrefix: string }): SqlParameter[] {
  return [pointerPrefix, MEDIA_SHA256_LENGTH, pointerPrefix, pointerPrefix, MEDIA_SHA256_LENGTH];
}

export function awaitingAttachmentStatement({ pointerPrefix, offset }: { pointerPrefix: string; offset: number }): SqlStatement {
  return {
    sql: `${AWAITING_POINTERS_SQL} ORDER BY p.sourceId, p.sha256 LIMIT ? OFFSET ?`,
    params: [...awaitingPointerParamsOf({ pointerPrefix }), MEDIA_ATTENTION_LIST_LIMIT, offset],
  };
}

export function awaitingAttachmentCountStatement({ pointerPrefix }: { pointerPrefix: string }): SqlStatement {
  return {
    sql: `SELECT COUNT(*) AS count FROM (${AWAITING_POINTERS_SQL})`,
    params: awaitingPointerParamsOf({ pointerPrefix }),
  };
}

export function holdMediaJobStatement({
  sourceId,
  sha256,
  attempts,
  reason,
  heldText,
  heldDecision,
  at,
}: {
  sourceId: string;
  sha256: string;
  attempts: number;
  reason: string;
  heldText: string | null;
  heldDecision: string | null;
  at: string;
}): SqlStatement {
  return {
    sql: `UPDATE media_jobs SET status = ?, attempts = ?, last_error = ?, extracted_characters = ?, held_text = ?, held_decision = ?, updated_at = ?
      WHERE source_id = ? AND sha256 = ?`,
    params: [
      MediaJobStatus.Held,
      attempts,
      reason,
      heldText === null ? null : heldText.length,
      heldText,
      heldDecision,
      at,
      sourceId,
      sha256,
    ],
  };
}

export function heldMediaJobsStatement({ sourceIds }: { sourceIds: string[] }): SqlStatement {
  return {
    sql: `SELECT source_id AS sourceId, sha256 AS sha256, attempts AS attempts, held_text AS heldText, held_decision AS heldDecision
      FROM media_jobs WHERE status = ? AND source_id IN (${placeholdersOf({ values: sourceIds })})`,
    params: [MediaJobStatus.Held, ...sourceIds],
  };
}

export function finishMediaJobStatement({
  sourceId,
  sha256,
  status,
  attempts,
  reason,
  extractedCharacters,
  at,
}: {
  sourceId: string;
  sha256: string;
  status: MediaJobStatus;
  attempts: number;
  reason: string | null;
  extractedCharacters: number | null;
  at: string;
}): SqlStatement {
  return {
    sql: `UPDATE media_jobs SET status = ?, attempts = ?, last_error = ?, extracted_characters = ?, held_text = NULL, held_decision = NULL, updated_at = ?
      WHERE source_id = ? AND sha256 = ?`,
    params: [status, attempts, reason, extractedCharacters, at, sourceId, sha256],
  };
}

export function rescheduleMediaJobStatement({
  sourceId,
  sha256,
  nextAttemptAt,
  reason,
  at,
}: {
  sourceId: string;
  sha256: string;
  nextAttemptAt: string;
  reason: string;
  at: string;
}): SqlStatement {
  return {
    sql: 'UPDATE media_jobs SET next_attempt_at = ?, last_error = ?, updated_at = ? WHERE source_id = ? AND sha256 = ?',
    params: [nextAttemptAt, reason, at, sourceId, sha256],
  };
}

export function retryMediaJobStatement({
  sourceId,
  sha256,
  attempts,
  nextAttemptAt,
  reason,
  at,
}: {
  sourceId: string;
  sha256: string;
  attempts: number;
  nextAttemptAt: string;
  reason: string;
  at: string;
}): SqlStatement {
  return {
    sql: 'UPDATE media_jobs SET attempts = ?, next_attempt_at = ?, last_error = ?, updated_at = ? WHERE source_id = ? AND sha256 = ?',
    params: [attempts, nextAttemptAt, reason, at, sourceId, sha256],
  };
}

const FAILED_JOB_KEYS_CAPPED = `SELECT source_id, sha256 FROM media_jobs WHERE status = ? ORDER BY updated_at, source_id, sha256 LIMIT ?`;

export function retryableFailedMediaJobCountStatement(): SqlStatement {
  return {
    sql: `SELECT COUNT(*) AS count FROM (${FAILED_JOB_KEYS_CAPPED})`,
    params: [MediaJobStatus.Failed, MEDIA_RETRY_FAILED_MAX_JOBS],
  };
}

export function retryFailedMediaPreparationsStatement({ at }: { at: string }): SqlStatement {
  return {
    sql: `UPDATE media_preparations SET status = ?, attempts = 0, uploaded_bytes = 0, next_attempt_at = ?, last_error = NULL, updated_at = ?
      WHERE status = ? AND original_sha256 IN (SELECT sha256 FROM (${FAILED_JOB_KEYS_CAPPED}))`,
    params: [MediaPreparationStatus.Pending, at, at, MediaPreparationStatus.Failed, MediaJobStatus.Failed, MEDIA_RETRY_FAILED_MAX_JOBS],
  };
}

export function retryFailedMediaJobsStatement({ at }: { at: string }): SqlStatement {
  return {
    sql: `UPDATE media_jobs SET status = ?, attempts = 0, next_attempt_at = ?, last_error = NULL, updated_at = ? WHERE (source_id, sha256) IN (${FAILED_JOB_KEYS_CAPPED})`,
    params: [MediaJobStatus.Pending, at, at, MediaJobStatus.Failed, MEDIA_RETRY_FAILED_MAX_JOBS],
  };
}

export function requeueMediaJobStatement({
  sourceId,
  sha256,
  nextAttemptAt,
  at,
}: {
  sourceId: string;
  sha256: string;
  nextAttemptAt: string;
  at: string;
}): SqlStatement {
  return {
    sql: 'UPDATE media_jobs SET status = ?, next_attempt_at = ?, last_error = NULL, updated_at = ? WHERE source_id = ? AND sha256 = ?',
    params: [MediaJobStatus.Pending, nextAttemptAt, at, sourceId, sha256],
  };
}

export function progressMediaJobStatement({
  sourceId,
  sha256,
  nextAttemptAt,
  at,
}: {
  sourceId: string;
  sha256: string;
  nextAttemptAt: string;
  at: string;
}): SqlStatement {
  return {
    sql: 'UPDATE media_jobs SET status = ?, attempts = 0, next_attempt_at = ?, last_error = NULL, updated_at = ? WHERE source_id = ? AND sha256 = ?',
    params: [MediaJobStatus.Pending, nextAttemptAt, at, sourceId, sha256],
  };
}

export type MediaJobWithMedia = { sourceId: string; sha256: string; mime: string; size: number };

export function mediaJobsWithStatusStatement({ status }: { status: MediaJobStatus }): SqlStatement {
  return {
    sql: `SELECT j.source_id AS sourceId, j.sha256 AS sha256, m.mime AS mime, m.size AS size
      FROM media_jobs j JOIN media m ON m.sha256 = j.sha256 WHERE j.status = ?`,
    params: [status],
  };
}
