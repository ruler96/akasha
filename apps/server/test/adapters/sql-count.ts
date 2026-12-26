const COUNT_UNAVAILABLE_MESSAGE = 'Count unavailable';

export async function countOf({ database, sql, params }: { database: SqlDatabase; sql: string; params: SqlParameter[] }): Promise<number> {
  const row = await database.first<{ total: number }>({ sql, params });
  if (row === null) throw new Error(COUNT_UNAVAILABLE_MESSAGE);
  return row.total;
}
import type { SqlDatabase, SqlParameter } from '@akasha/store-sqlite';
