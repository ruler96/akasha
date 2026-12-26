import { DATABASE_FALSE, DATABASE_TRUE, type BoxRecord, type BoxRepository, type NewBox, type BoxScope } from '@akasha/core';
import { boxVisibilitySql } from './box-scope-sql';
import type { SqlDatabase } from './sql-database-port';
import type { SqlStatement } from './types/sql-database.types';
import { auditStatement } from './audit-statements';

const BOX_COLUMNS = `b.id AS id, b.slug AS slug, b.name AS name, b.description AS description, b.domain AS domain,
  b.sensitivity AS sensitivity, b.restricted AS restricted, b.archived_at AS archivedAt`;

export function visibleBoxesStatement({ boxScope }: { boxScope: BoxScope }): SqlStatement {
  const visibility = boxVisibilitySql({ boxScope, alias: 'b.' });
  return { sql: `SELECT ${BOX_COLUMNS} FROM boxes b WHERE ${visibility.sql} ORDER BY b.id`, params: visibility.params };
}

export function visibleBoxBySlugStatement({ boxScope, slug }: { boxScope: BoxScope; slug: string }): SqlStatement {
  const visibility = boxVisibilitySql({ boxScope, alias: 'b.' });
  return { sql: `SELECT ${BOX_COLUMNS} FROM boxes b WHERE b.slug = ? AND ${visibility.sql}`, params: [slug, ...visibility.params] };
}

export function createBoxStatement({ slug, name, description, domain, sensitivity, restricted, at }: NewBox): SqlStatement {
  return {
    sql: 'INSERT INTO boxes (slug, name, description, domain, sensitivity, restricted, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    params: [slug, name, description, domain, sensitivity, restricted ? DATABASE_TRUE : DATABASE_FALSE, at],
  };
}

function renameBoxStatement({ boxId, name }: { boxId: number; name: string }): SqlStatement {
  return { sql: 'UPDATE boxes SET name = ? WHERE id = ?', params: [name, boxId] };
}

function setBoxRestrictionStatement({ boxId, restricted }: { boxId: number; restricted: boolean }): SqlStatement {
  return { sql: 'UPDATE boxes SET restricted = ? WHERE id = ?', params: [restricted ? DATABASE_TRUE : DATABASE_FALSE, boxId] };
}

export function archiveBoxStatement({ boxId, at }: { boxId: number; at: string }): SqlStatement {
  return { sql: 'UPDATE boxes SET archived_at = ? WHERE id = ?', params: [at, boxId] };
}

export function sqlBoxRepository({ database }: { database: SqlDatabase }): BoxRepository {
  return {
    visibleBoxes: ({ boxScope }) => database.all<BoxRecord>(visibleBoxesStatement({ boxScope })),
    visibleBoxBySlug: ({ boxScope, slug }) => database.first<BoxRecord>(visibleBoxBySlugStatement({ boxScope, slug })),
    createBox: (box) => database.run(createBoxStatement(box)),
    renameBox: ({ boxId, name, audit }) => database.transaction([renameBoxStatement({ boxId, name }), auditStatement(audit)]),
    setBoxRestriction: ({ boxId, restricted, audit }) =>
      database.transaction([setBoxRestrictionStatement({ boxId, restricted }), auditStatement(audit)]),
    archiveBox: ({ boxId, at, audit }) => database.transaction([archiveBoxStatement({ boxId, at }), auditStatement(audit)]),
  };
}
