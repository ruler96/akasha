import type { SqlDatabase, SqlStatement } from '@akasha/core';

export function createDurableDatabase({ storage }: { storage: DurableObjectStorage }): SqlDatabase {
  function rowsOf<Row>(statement: SqlStatement): Row[] {
    return storage.sql.exec<Record<string, SqlStorageValue>>(statement.sql, ...statement.params).toArray() as Row[];
  }

  return {
    async all<Row>(statement: SqlStatement): Promise<Row[]> {
      return rowsOf<Row>(statement);
    },
    async first<Row>(statement: SqlStatement): Promise<Row | null> {
      const [row] = rowsOf<Row>(statement);
      if (row === undefined) return null;
      return row;
    },
    async run(statement: SqlStatement): Promise<void> {
      rowsOf(statement);
    },
    async transaction(statements: SqlStatement[]): Promise<void> {
      storage.transactionSync(() => statements.forEach((statement) => rowsOf(statement)));
    },
  };
}
