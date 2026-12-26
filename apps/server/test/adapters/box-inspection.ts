import { DATABASE_FALSE } from '@akasha/core';
import type { SqlDatabase, SqlStatement } from '@akasha/store-sqlite';
import type { BoxInspectionPort, BoxRow } from '../box-inspection-port';

export function sqlBoxInspectionOf({ database }: { database: SqlDatabase }): BoxInspectionPort {
  return {
    boxRows: () => database.all<BoxRow>({ sql: 'SELECT slug, restricted, name, archived_at FROM boxes ORDER BY id', params: [] }),
    boxIdsBySlug: async ({ slug }) => {
      const rows = await database.all<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [slug] });
      return rows.map(({ id }) => id);
    },
    boxIdsBySlugPrefix: ({ prefix }) =>
      database.all<{ id: number; slug: string }>({
        sql: 'SELECT id, slug FROM boxes WHERE slug LIKE ? ORDER BY id',
        params: [`${prefix}%`],
      }),
    insertBoxes: ({ boxes }) =>
      database.transaction(
        boxes.map((box): SqlStatement => ({
          sql: 'INSERT INTO boxes (slug, name, description, domain, sensitivity, restricted, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          params: [box.slug, box.name, null, box.domain, box.sensitivity, DATABASE_FALSE, box.createdAt],
        })),
      ),
  };
}
