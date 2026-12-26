import {
  INTAKE_COUNT_FAILED_MESSAGE,
  type DuplicateRecordGroup,
  type DuplicateSourceGroup,
  type IntakeDuplicates,
  type BoxScope,
} from '@akasha/core';
import { boxVisibilitySql } from './box-scope-sql';
import { firstRowOf } from './first-row';
import type { SqlDatabase } from './sql-database-port';
import type { SqlStatement } from './types/sql-database.types';
import type { SourceRow, RecordRow, TotalRow } from './types/intake-duplicates.types';

const SOURCE_BOX_JOIN = 'FROM sources s JOIN boxes b ON b.id = s.box_id';
const NOT_IMPORTED_BOX_JOIN = 'FROM not_imported n JOIN boxes b ON b.id = n.box_id';
const LIVE_REFERENCE = 'external_reference IS NOT NULL AND superseded_by IS NULL';
const GROUPED_IN_MORE_THAN_ONE_BOX = 'HAVING COUNT(DISTINCT box_id) > 1';

function visibleBoxesOf({ boxScope, column }: { boxScope: BoxScope; column: string }): SqlStatement {
  const visibility = boxVisibilitySql({ boxScope, alias: 'visible_box.' });
  return {
    sql: `${column} IN (SELECT visible_box.id FROM boxes visible_box WHERE ${visibility.sql})`,
    params: visibility.params,
  };
}

function contentRowsStatement({ boxScope, limit }: { boxScope: BoxScope; limit: number }): SqlStatement {
  const outer = visibleBoxesOf({ boxScope, column: 's.box_id' });
  const groups = visibleBoxesOf({ boxScope, column: 'box_id' });
  return {
    sql: `SELECT s.content_hash AS groupKey, s.id AS sourceId, b.slug AS boxSlug ${SOURCE_BOX_JOIN}
      WHERE ${outer.sql} AND s.content_hash IN (SELECT content_hash FROM sources WHERE ${groups.sql}
        GROUP BY content_hash ${GROUPED_IN_MORE_THAN_ONE_BOX} ORDER BY content_hash LIMIT ?)
      ORDER BY s.content_hash, b.slug, s.id`,
    params: [...outer.params, ...groups.params, limit],
  };
}

function contentCountStatement({ boxScope }: { boxScope: BoxScope }): SqlStatement {
  const groups = visibleBoxesOf({ boxScope, column: 'box_id' });
  return {
    sql: `SELECT COUNT(*) AS total FROM (SELECT content_hash FROM sources WHERE ${groups.sql}
      GROUP BY content_hash ${GROUPED_IN_MORE_THAN_ONE_BOX})`,
    params: groups.params,
  };
}

function referenceRowsStatement({ boxScope, limit }: { boxScope: BoxScope; limit: number }): SqlStatement {
  const outer = visibleBoxesOf({ boxScope, column: 's.box_id' });
  const groups = visibleBoxesOf({ boxScope, column: 'box_id' });
  return {
    sql: `SELECT s.external_reference AS groupKey, s.id AS sourceId, b.slug AS boxSlug ${SOURCE_BOX_JOIN}
      WHERE ${outer.sql} AND s.superseded_by IS NULL AND s.external_reference IN (SELECT external_reference FROM sources
        WHERE ${LIVE_REFERENCE} AND ${groups.sql} GROUP BY external_reference ${GROUPED_IN_MORE_THAN_ONE_BOX}
        ORDER BY external_reference LIMIT ?)
      ORDER BY s.external_reference, b.slug, s.id`,
    params: [...outer.params, ...groups.params, limit],
  };
}

function referenceCountStatement({ boxScope }: { boxScope: BoxScope }): SqlStatement {
  const groups = visibleBoxesOf({ boxScope, column: 'box_id' });
  return {
    sql: `SELECT COUNT(*) AS total FROM (SELECT external_reference FROM sources WHERE ${LIVE_REFERENCE} AND ${groups.sql}
      GROUP BY external_reference ${GROUPED_IN_MORE_THAN_ONE_BOX})`,
    params: groups.params,
  };
}

function notImportedRowsStatement({ boxScope, limit }: { boxScope: BoxScope; limit: number }): SqlStatement {
  const outer = visibleBoxesOf({ boxScope, column: 'n.box_id' });
  const groups = visibleBoxesOf({ boxScope, column: 'box_id' });
  return {
    sql: `SELECT n.sha256 AS groupKey, b.slug AS boxSlug ${NOT_IMPORTED_BOX_JOIN}
      WHERE ${outer.sql} AND n.sha256 IN (SELECT sha256 FROM not_imported WHERE ${groups.sql}
        GROUP BY sha256 ${GROUPED_IN_MORE_THAN_ONE_BOX} ORDER BY sha256 LIMIT ?)
      ORDER BY n.sha256, b.slug`,
    params: [...outer.params, ...groups.params, limit],
  };
}

function notImportedCountStatement({ boxScope }: { boxScope: BoxScope }): SqlStatement {
  const groups = visibleBoxesOf({ boxScope, column: 'box_id' });
  return {
    sql: `SELECT COUNT(*) AS total FROM (SELECT sha256 FROM not_imported WHERE ${groups.sql}
      GROUP BY sha256 ${GROUPED_IN_MORE_THAN_ONE_BOX})`,
    params: groups.params,
  };
}

function sourceGroupsOf({ rows }: { rows: SourceRow[] }): DuplicateSourceGroup[] {
  const keys = [...new Set(rows.map((row) => row.groupKey))];
  return keys.map((key) => {
    const members = rows.filter((row) => row.groupKey === key);
    return { key, sourceIds: members.map((row) => row.sourceId), boxSlugs: [...new Set(members.map((row) => row.boxSlug))] };
  });
}

function recordGroupsOf({ rows }: { rows: RecordRow[] }): DuplicateRecordGroup[] {
  const keys = [...new Set(rows.map((row) => row.groupKey))];
  return keys.map((key) => ({ key, boxSlugs: [...new Set(rows.filter((row) => row.groupKey === key).map((row) => row.boxSlug))] }));
}

async function countOf({ database, statement }: { database: SqlDatabase; statement: SqlStatement }): Promise<number> {
  const row = await firstRowOf<TotalRow>({ database, statement, message: INTAKE_COUNT_FAILED_MESSAGE });
  return row.total;
}

export function sqlIntakeDuplicates({ database }: { database: SqlDatabase }): IntakeDuplicates {
  return {
    report: async ({ boxScope, limit }) => {
      const contentRows = await database.all<SourceRow>(contentRowsStatement({ boxScope, limit }));
      const referenceRows = await database.all<SourceRow>(referenceRowsStatement({ boxScope, limit }));
      const notImportedRows = await database.all<RecordRow>(notImportedRowsStatement({ boxScope, limit }));
      return {
        contentHashes: {
          count: await countOf({ database, statement: contentCountStatement({ boxScope }) }),
          groups: sourceGroupsOf({ rows: contentRows }),
        },
        externalReferences: {
          count: await countOf({ database, statement: referenceCountStatement({ boxScope }) }),
          groups: sourceGroupsOf({ rows: referenceRows }),
        },
        notImported: {
          count: await countOf({ database, statement: notImportedCountStatement({ boxScope }) }),
          groups: recordGroupsOf({ rows: notImportedRows }),
        },
      };
    },
  };
}
