import type { Fetcher } from '@akasha/client';
import type { EndToEndMediaInspectionPort } from '../media-inspection-port';

const ROWS_ROUTE = '/e2e/rows';
const DESCENDANT_SOURCES_SQL = `WITH RECURSIVE descendants(id) AS (
  SELECT id FROM sources WHERE part_of_source_id = ?
  UNION SELECT s.id FROM sources s JOIN descendants d ON s.part_of_source_id = d.id
) SELECT id FROM descendants`;
const SETTLEMENT_SQL = `WITH RECURSIVE family(id) AS (
    SELECT ? UNION SELECT s.id FROM sources s JOIN family f ON s.part_of_source_id = f.id
  ) SELECT (SELECT COUNT(*) FROM media_jobs WHERE source_id IN family) AS jobs,
    (SELECT COUNT(*) FROM media_jobs WHERE source_id IN family AND status = 'pending') AS pending,
    (SELECT COUNT(*) FROM media_preparations WHERE original_sha256 = ? AND status IN ('pending', 'running')) AS open`;

export function rowsMediaInspectionOf({ fetcher, origin }: { fetcher: Fetcher; origin: string }): EndToEndMediaInspectionPort {
  async function rowsOf({
    ownerId,
    sql,
    params,
  }: {
    ownerId: string;
    sql: string;
    params: (string | number)[];
  }): Promise<Record<string, number | string>[]> {
    const response = await fetcher(`${origin}${ROWS_ROUTE}`, { method: 'POST', body: JSON.stringify({ ownerId, sql, params }) });
    return (await response.json()) as Record<string, number | string>[];
  }

  return {
    jobReasons: async ({ ownerId, sourceId }) => {
      const rows = await rowsOf({
        ownerId,
        sql: 'SELECT status, last_error AS reason FROM media_jobs WHERE source_id = ?',
        params: [sourceId],
      });
      return rows.map((row) => ({ status: String(row.status), reason: row.reason === null ? null : String(row.reason) }));
    },
    settlement: async ({ ownerId, sourceId, sha256 }) => {
      const [row] = await rowsOf({ ownerId, sql: SETTLEMENT_SQL, params: [sourceId, sha256] });
      if (row === undefined) return null;
      return { jobs: Number(row.jobs), pending: Number(row.pending), open: Number(row.open) };
    },
    jobStatusCounts: async ({ ownerId, sourceId }) => {
      const rows = await rowsOf({
        ownerId,
        sql: 'SELECT status, COUNT(*) AS count FROM media_jobs WHERE source_id = ? GROUP BY status',
        params: [sourceId],
      });
      return Object.fromEntries(rows.map((row) => [String(row.status), Number(row.count)]));
    },
    renditionCount: async ({ ownerId, sha256 }) => {
      const [row] = await rowsOf({
        ownerId,
        sql: 'SELECT COUNT(*) AS count FROM media_renditions WHERE original_sha256 = ?',
        params: [sha256],
      });
      return Number(row?.count);
    },
    preparationStatus: async ({ ownerId, sha256 }) => {
      const [row] = await rowsOf({ ownerId, sql: 'SELECT status FROM media_preparations WHERE original_sha256 = ?', params: [sha256] });
      return row === undefined ? null : String(row.status);
    },
    renditionMimeCounts: async ({ ownerId, sha256 }) => {
      const rows = await rowsOf({
        ownerId,
        sql: 'SELECT m.mime AS mime, COUNT(*) AS count FROM media_renditions r JOIN media m ON m.sha256 = r.rendition_sha256 WHERE r.original_sha256 = ? GROUP BY m.mime',
        params: [sha256],
      });
      return Object.fromEntries(rows.map((row) => [String(row.mime), Number(row.count)]));
    },
    renditionShas: async ({ ownerId, sha256, mime }) => {
      const rows = await rowsOf({
        ownerId,
        sql: 'SELECT r.rendition_sha256 AS sha256 FROM media_renditions r JOIN media m ON m.sha256 = r.rendition_sha256 WHERE r.original_sha256 = ? AND m.mime = ?',
        params: [sha256, mime],
      });
      return rows.map((row) => String(row.sha256));
    },
    sourceIdOfMedia: async ({ ownerId, sha256 }) => {
      const [row] = await rowsOf({
        ownerId,
        sql: 'SELECT source_id AS sourceId FROM media_jobs WHERE sha256 = ? LIMIT 1',
        params: [sha256],
      });
      return row === undefined ? null : String(row.sourceId);
    },
    descendantSourceIds: async ({ ownerId, sourceId }) => {
      const rows = await rowsOf({ ownerId, sql: DESCENDANT_SOURCES_SQL, params: [sourceId] });
      return rows.map((row) => String(row.id));
    },
  };
}
