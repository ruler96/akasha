function preparedOf({ directory, statement }: { directory: D1Database; statement: SqlStatement }): D1PreparedStatement {
  return directory.prepare(statement.sql).bind(...statement.params);
}

export function d1SqlDatabaseOf({ directory }: { directory: D1Database }): SqlDatabase {
  return {
    async all<Row>(statement: SqlStatement): Promise<Row[]> {
      const result = await preparedOf({ directory, statement }).all<Row>();
      return result.results;
    },
    async first<Row>(statement: SqlStatement): Promise<Row | null> {
      return preparedOf({ directory, statement }).first<Row>();
    },
    async run(statement: SqlStatement): Promise<void> {
      await preparedOf({ directory, statement }).run();
    },
    async transaction(statements: SqlStatement[]): Promise<void> {
      await directory.batch(statements.map((statement) => preparedOf({ directory, statement })));
    },
  };
}
import type { SqlDatabase, SqlStatement } from '@akasha/store-sqlite';
