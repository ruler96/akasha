import type { SqlDatabase, SqlStatement } from '@akasha/store-sqlite';
import { STORAGE_ERROR_MESSAGE } from '../constants';

export function createDurableDatabase({
  storage,
  exposeCause,
}: {
  storage: DurableObjectStorage;
  exposeCause: () => boolean;
}): SqlDatabase {
  function rowsOf<Row>(statement: SqlStatement): Row[] {
    try {
      return storage.sql.exec<Record<string, SqlStorageValue>>(statement.sql, ...statement.params).toArray() as Row[];
    } catch (error) {
      if (!exposeCause()) throw new Error(STORAGE_ERROR_MESSAGE);
      throw new Error(`${STORAGE_ERROR_MESSAGE}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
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
