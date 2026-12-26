import { type LinkableMedia, MediaJobStatus, mediaJobStatusOf, type SqlStatement } from '@akasha/core';

export function linkMediaStatements({
  sourceId,
  media,
  initialAttempts,
  at,
}: {
  sourceId: string;
  media: LinkableMedia[];
  initialAttempts: number;
  at: string;
}): SqlStatement[] {
  return media.flatMap(({ sha256, mime, size }): SqlStatement[] => [
    { sql: 'INSERT INTO source_media (source_id, sha256) VALUES (?, ?)', params: [sourceId, sha256] },
    {
      sql: 'INSERT INTO media_jobs (source_id, sha256, status, attempts, next_attempt_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      params: [sourceId, sha256, mediaJobStatusOf({ mime, size }), initialAttempts, at, at],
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

export function retryableFailedMediaJobCountStatement({ limit }: { limit: number }): SqlStatement {
  return {
    sql: `SELECT COUNT(*) AS count FROM (${FAILED_JOB_KEYS_CAPPED})`,
    params: [MediaJobStatus.Failed, limit],
  };
}

export function retryFailedMediaJobsStatement({
  at,
  limit,
  resetAttempts,
}: {
  at: string;
  limit: number;
  resetAttempts: number;
}): SqlStatement {
  return {
    sql: `UPDATE media_jobs SET status = ?, attempts = ?, next_attempt_at = ?, last_error = NULL, updated_at = ? WHERE (source_id, sha256) IN (${FAILED_JOB_KEYS_CAPPED})`,
    params: [MediaJobStatus.Pending, resetAttempts, at, at, MediaJobStatus.Failed, limit],
  };
}

export function requeueMediaJobStatement({
  sourceId,
  sha256,
  nextAttemptAt,
  resetAttempts,
  at,
}: {
  sourceId: string;
  sha256: string;
  nextAttemptAt: string;
  resetAttempts: number;
  at: string;
}): SqlStatement {
  return {
    sql: 'UPDATE media_jobs SET status = ?, attempts = ?, next_attempt_at = ?, last_error = NULL, updated_at = ? WHERE source_id = ? AND sha256 = ?',
    params: [MediaJobStatus.Pending, resetAttempts, nextAttemptAt, at, sourceId, sha256],
  };
}

export function progressMediaJobStatement({
  sourceId,
  sha256,
  nextAttemptAt,
  resetAttempts,
  at,
}: {
  sourceId: string;
  sha256: string;
  nextAttemptAt: string;
  resetAttempts: number;
  at: string;
}): SqlStatement {
  return {
    sql: 'UPDATE media_jobs SET status = ?, attempts = ?, next_attempt_at = ?, last_error = NULL, updated_at = ? WHERE source_id = ? AND sha256 = ?',
    params: [MediaJobStatus.Pending, resetAttempts, nextAttemptAt, at, sourceId, sha256],
  };
}
