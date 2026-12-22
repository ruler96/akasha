import type { SqlStatement } from './sql-database';

export type DuplicateSourceRow = { groupKey: string; sourceId: string; boxSlug: string };
export type DuplicateRecordRow = { groupKey: string; boxSlug: string };

const SOURCE_BOX_JOIN = 'FROM sources s JOIN boxes b ON b.id = s.box_id';
const SUPERSEDED_FILTER = 'superseded_by IS NULL';

export function duplicateContentRowsStatement({ limit }: { limit: number }): SqlStatement {
  return {
    sql: `SELECT s.content_hash AS groupKey, s.id AS sourceId, b.slug AS boxSlug ${SOURCE_BOX_JOIN}
      WHERE s.content_hash IN (SELECT content_hash FROM sources GROUP BY content_hash HAVING COUNT(DISTINCT box_id) > 1 ORDER BY content_hash LIMIT ?)
      ORDER BY s.content_hash, b.slug, s.id`,
    params: [limit],
  };
}

export function duplicateContentCountStatement(): SqlStatement {
  return {
    sql: 'SELECT COUNT(*) AS total FROM (SELECT content_hash FROM sources GROUP BY content_hash HAVING COUNT(DISTINCT box_id) > 1)',
    params: [],
  };
}

export function duplicateExternalReferenceRowsStatement({ limit }: { limit: number }): SqlStatement {
  return {
    sql: `SELECT s.external_reference AS groupKey, s.id AS sourceId, b.slug AS boxSlug ${SOURCE_BOX_JOIN}
      WHERE s.external_reference IN (SELECT external_reference FROM sources WHERE external_reference IS NOT NULL AND ${SUPERSEDED_FILTER}
        GROUP BY external_reference HAVING COUNT(DISTINCT box_id) > 1 ORDER BY external_reference LIMIT ?)
      AND s.${SUPERSEDED_FILTER}
      ORDER BY s.external_reference, b.slug, s.id`,
    params: [limit],
  };
}

export function duplicateExternalReferenceCountStatement(): SqlStatement {
  return {
    sql: `SELECT COUNT(*) AS total FROM (SELECT external_reference FROM sources WHERE external_reference IS NOT NULL AND ${SUPERSEDED_FILTER}
      GROUP BY external_reference HAVING COUNT(DISTINCT box_id) > 1)`,
    params: [],
  };
}

export function duplicateNotImportedRowsStatement({ limit }: { limit: number }): SqlStatement {
  return {
    sql: `SELECT n.sha256 AS groupKey, b.slug AS boxSlug FROM not_imported n JOIN boxes b ON b.id = n.box_id
      WHERE n.sha256 IN (SELECT sha256 FROM not_imported GROUP BY sha256 HAVING COUNT(DISTINCT box_id) > 1 ORDER BY sha256 LIMIT ?)
      ORDER BY n.sha256, b.slug`,
    params: [limit],
  };
}

export function duplicateNotImportedCountStatement(): SqlStatement {
  return {
    sql: 'SELECT COUNT(*) AS total FROM (SELECT sha256 FROM not_imported GROUP BY sha256 HAVING COUNT(DISTINCT box_id) > 1)',
    params: [],
  };
}
