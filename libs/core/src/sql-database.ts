import type { SqlParameter } from './types/sql-database.types';

export type SqlStatement = { sql: string; params: SqlParameter[] };

export function jsonInSql({ column, values }: { column: string; values: SqlParameter[] }): SqlStatement {
  return { sql: `${column} IN (SELECT value FROM json_each(?))`, params: [JSON.stringify(values)] };
}

export interface SqlDatabase {
  all<Row>(statement: SqlStatement): Promise<Row[]>;
  first<Row>(statement: SqlStatement): Promise<Row | null>;
  run(statement: SqlStatement): Promise<void>;
  transaction(statements: SqlStatement[]): Promise<void>;
}
