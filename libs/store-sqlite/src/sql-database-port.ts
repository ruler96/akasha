import type { SqlStatement } from './types/sql-database.types';

export type SqlDatabase = {
  all<Row>(statement: SqlStatement): Promise<Row[]>;
  first<Row>(statement: SqlStatement): Promise<Row | null>;
  run(statement: SqlStatement): Promise<void>;
  transaction(statements: SqlStatement[]): Promise<void>;
};
