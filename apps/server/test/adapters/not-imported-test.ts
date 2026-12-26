import type { NotImportedTestPort } from '../not-imported-test-port';
import type { SqlDatabase } from '@akasha/store-sqlite';
import { countOf } from './sql-count';

export function sqlNotImportedTestOf({ database }: { database: SqlDatabase }): NotImportedTestPort {
  return {
    backdateRecord: async ({ sha256, recordedAt }) => {
      await database.run({ sql: 'UPDATE not_imported SET recorded_at = ? WHERE sha256 = ?', params: [recordedAt, sha256] });
    },
    recordCount: ({ sha256 }) =>
      countOf({ database, sql: 'SELECT COUNT(*) AS total FROM not_imported WHERE sha256 = ?', params: [sha256] }),
  };
}
