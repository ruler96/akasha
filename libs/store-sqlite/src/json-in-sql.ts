export function jsonInSql({ column, values }: { column: string; values: SqlParameter[] }): SqlStatement {
  return { sql: `${column} IN (SELECT value FROM json_each(?))`, params: [JSON.stringify(values)] };
}
import type { SqlParameter, SqlStatement } from './types/sql-database.types';
