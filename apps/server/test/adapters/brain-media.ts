import type { SqlDatabase, SqlParameter } from '@akasha/store-sqlite';
import type {
  BrainMediaPort,
  MediaJobOfMedia,
  MediaJobRow,
  MediaJobSummary,
  MediaPreparationRow,
  MediaRow,
  SourceMediaRow,
  StoredEdgeJob,
  StoredMediaJob,
} from '../brain-media-port';

export function sqlBrainMediaOf({ database }: { database: SqlDatabase }): BrainMediaPort {
  async function total({ sql, params }: { sql: string; params: SqlParameter[] }): Promise<number> {
    const [row] = await database.all<{ total: number }>({ sql, params });
    if (row === undefined) throw new Error('Count unavailable');
    return row.total;
  }
  async function update({ sql, params }: { sql: string; params: SqlParameter[] }): Promise<void> {
    await database.run({ sql, params });
  }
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
    boxIdOfSlug: async ({ slug }) => {
      const [row] = await database.all<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [slug] });
      if (row === undefined) throw new Error('Box missing');
      return row.id;
    },
    mediaJobsOfSource: ({ sourceId }) =>
      database.all<StoredMediaJob>({
        sql: 'SELECT status, attempts, last_error AS lastError, extracted_characters AS extractedCharacters, next_attempt_at AS nextAttemptAt FROM media_jobs WHERE source_id = ?',
        params: [sourceId],
      }),
    mediaJobsOfMedia: ({ sourceId, sha256 }) =>
      database.all<MediaJobOfMedia>({
        sql: 'SELECT status, last_error AS lastError FROM media_jobs WHERE source_id = ? AND sha256 = ?',
        params: [sourceId, sha256],
      }),
    mediaJobSummaries: () =>
      database.all<MediaJobSummary>({
        sql: 'SELECT source_id AS sourceId, sha256, status, attempts, extracted_characters AS extractedCharacters FROM media_jobs ORDER BY source_id',
        params: [],
      }),
    mediaJobCountOfSource: ({ sourceId }) =>
      total({ sql: 'SELECT COUNT(*) AS total FROM media_jobs WHERE source_id = ?', params: [sourceId] }),
    mediaJobCountOfMedia: ({ sha256 }) => total({ sql: 'SELECT COUNT(*) AS total FROM media_jobs WHERE sha256 = ?', params: [sha256] }),
    heldTextOfSource: ({ sourceId }) =>
      database.all<{ heldText: string | null }>({
        sql: 'SELECT held_text AS heldText FROM media_jobs WHERE source_id = ?',
        params: [sourceId],
      }),
    mediaMimes: ({ sha256 }) => database.all<{ mime: string }>({ sql: 'SELECT mime FROM media WHERE sha256 = ?', params: [sha256] }),
    chunkVectors: ({ sourceId }) =>
      database.all<{ vector: string }>({
        sql: 'SELECT vector FROM source_chunks WHERE source_id = ? ORDER BY chunk_index',
        params: [sourceId],
      }),
    edgeJobsOfSource: ({ sourceId }) =>
      database.all<StoredEdgeJob>({
        sql: 'SELECT state, content_sha256 AS contentSha256 FROM edge_jobs WHERE source_id = ? ORDER BY id',
        params: [sourceId],
      }),
    edgeJobCountOfSource: ({ sourceId }) =>
      total({ sql: 'SELECT COUNT(*) AS total FROM edge_jobs WHERE source_id = ?', params: [sourceId] }),
    setMediaMime: ({ sha256, mime }) => update({ sql: 'UPDATE media SET mime = ? WHERE sha256 = ?', params: [mime, sha256] }),
    setMediaSize: ({ sha256, size }) => update({ sql: 'UPDATE media SET size = ? WHERE sha256 = ?', params: [size, sha256] }),
    setJobStatus: ({ sourceId, status }) =>
      update({ sql: 'UPDATE media_jobs SET status = ? WHERE source_id = ?', params: [status, sourceId] }),
    setJobStatusWithError: ({ sourceId, status, lastError }) =>
      update({ sql: 'UPDATE media_jobs SET status = ?, last_error = ? WHERE source_id = ?', params: [status, lastError, sourceId] }),
    setJobAttempts: ({ sourceId, attempts, lastError }) =>
      update({ sql: 'UPDATE media_jobs SET attempts = ?, last_error = ? WHERE source_id = ?', params: [attempts, lastError, sourceId] }),
    setJobErrorOfMedia: ({ sha256, lastError }) =>
      update({ sql: 'UPDATE media_jobs SET last_error = ? WHERE sha256 = ?', params: [lastError, sha256] }),
    setJobNextAttempt: ({ sourceId, nextAttemptAt }) =>
      update({ sql: 'UPDATE media_jobs SET next_attempt_at = ? WHERE source_id = ?', params: [nextAttemptAt, sourceId] }),
    setJobUpdatedAt: ({ sourceId, updatedAt }) =>
      update({ sql: 'UPDATE media_jobs SET updated_at = ? WHERE source_id = ?', params: [updatedAt, sourceId] }),
    setEdgeJobState: ({ sourceId, state }) =>
      update({ sql: 'UPDATE edge_jobs SET state = ? WHERE source_id = ?', params: [state, sourceId] }),
    mediaCounts: () => database.all<{ total: number }>({ sql: 'SELECT COUNT(*) AS total FROM media', params: [] }),
  };
}
