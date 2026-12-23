import { MEDIA_RETRY_FAILED_MAX_JOBS } from './constants';
import type { Domain, Sensitivity } from './contract';
import { MediaJobStatus, mediaJobStatusOf } from './media-extraction';
import { MediaPreparationStatus } from './media-preparation';
import type { SqlStatement } from './sql-database';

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

export type PendingMediaJob = {
  sourceId: string;
  sha256: string;
  mime: string;
  size: number;
  reason: string | null;
  nextAttemptAt: string;
};

export type UnsupportedMediaJob = { sourceId: string; sha256: string; mime: string; size: number; lastError: string | null };

export type AwaitingAttachment = { sourceId: string; sha256: string };

export type MediaJobWithMedia = { sourceId: string; sha256: string; mime: string; size: number };

export function linkMediaStatements({ sourceId, media, at }: { sourceId: string; media: LinkableMedia[]; at: string }): SqlStatement[] {
  return media.flatMap(({ sha256, mime, size }): SqlStatement[] => [
    { sql: 'INSERT INTO source_media (source_id, sha256) VALUES (?, ?)', params: [sourceId, sha256] },
    {
      sql: 'INSERT INTO media_jobs (source_id, sha256, status, attempts, next_attempt_at, updated_at) VALUES (?, ?, ?, 0, ?, ?)',
      params: [sourceId, sha256, mediaJobStatusOf({ mime, size }), at, at],
    },
  ]);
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
