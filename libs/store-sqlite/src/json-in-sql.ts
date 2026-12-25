import type { SqlStatement, SqlParameter } from '@akasha/core';

export function jsonInSql({ column, values }: { column: string; values: SqlParameter[] }): SqlStatement {
  return { sql: `${column} IN (SELECT value FROM json_each(?))`, params: [JSON.stringify(values)] };
}
