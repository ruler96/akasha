import type { SqlDatabase, SqlStatement } from '@akasha/core';

export function createD1Database({ database }: { database: D1Database }): SqlDatabase {
  function prepare(statement: SqlStatement): D1PreparedStatement {
    return database.prepare(statement.sql).bind(...statement.params);
  }

  return {
    async all<Row>(statement: SqlStatement): Promise<Row[]> {
      const result = await prepare(statement).all<Row>();
      return result.results;
    },
    first<Row>(statement: SqlStatement): Promise<Row | null> {
      return prepare(statement).first<Row>();
    },
    async run(statement: SqlStatement): Promise<void> {
      await prepare(statement).run();
    },
    async transaction(statements: SqlStatement[]): Promise<void> {
      await database.batch(statements.map(prepare));
    },
  };
}
