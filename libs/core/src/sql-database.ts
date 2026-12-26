import type { SqlParameter } from './types/sql-database.types';

export type SqlStatement = { sql: string; params: SqlParameter[] };

export interface SqlDatabase {
  all<Row>(statement: SqlStatement): Promise<Row[]>;
  first<Row>(statement: SqlStatement): Promise<Row | null>;
  run(statement: SqlStatement): Promise<void>;
  transaction(statements: SqlStatement[]): Promise<void>;
}
