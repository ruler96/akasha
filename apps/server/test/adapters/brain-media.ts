import type { SqlDatabase } from '@akasha/store-sqlite';
import type { BrainMediaPort, MediaJobRow, MediaPreparationRow, MediaRow, SourceMediaRow } from '../brain-media-port';

export function sqlBrainMediaOf({ database }: { database: SqlDatabase }): BrainMediaPort {
  return {
    insertMedia: async ({ media }) => {
      await database.run({
        sql: 'INSERT INTO media (sha256, mime, size, uploaded_at) VALUES (?, ?, ?, ?)',
        params: [media.sha256, media.mime, media.size, media.uploadedAt],
      });
    },
    mediaRows: () => database.all<MediaRow>({ sql: 'SELECT sha256, mime, size FROM media', params: [] }),
    sourceMediaRows: () => database.all<SourceMediaRow>({ sql: 'SELECT source_id AS sourceId, sha256 FROM source_media', params: [] }),
    mediaJobRows: ({ sourceId }) =>
      database.all<MediaJobRow>({
        sql: 'SELECT sha256, status, attempts, last_error AS lastError FROM media_jobs WHERE source_id = ? ORDER BY sha256',
        params: [sourceId],
      }),
    mediaJobNextAttempts: async ({ sourceId }) => {
      const rows = await database.all<{ nextAttemptAt: string }>({
        sql: 'SELECT next_attempt_at AS nextAttemptAt FROM media_jobs WHERE source_id = ?',
        params: [sourceId],
      });
      return rows.map((row) => row.nextAttemptAt);
    },
    makeMediaJobsDue: async ({ status, nextAttemptAt }) => {
      await database.run({ sql: 'UPDATE media_jobs SET next_attempt_at = ? WHERE status = ?', params: [nextAttemptAt, status] });
    },
    deleteMediaJobs: async ({ sha256 }) => {
      await database.run({ sql: 'DELETE FROM media_jobs WHERE sha256 = ?', params: [sha256] });
    },
    mediaPreparationOf: ({ sha256 }) =>
      database.first<MediaPreparationRow>({
        sql: 'SELECT status, attempts, uploaded_bytes AS uploadedBytes, rendered_by AS renderedBy, last_error AS lastError FROM media_preparations WHERE original_sha256 = ?',
        params: [sha256],
      }),
    renditionHashesOf: async ({ originalSha256 }) => {
      const rows = await database.all<{ sha256: string }>({
        sql: 'SELECT rendition_sha256 AS sha256 FROM media_renditions WHERE original_sha256 = ? ORDER BY rendition_sha256',
        params: [originalSha256],
      });
      return rows.map((row) => row.sha256);
    },
  };
}
