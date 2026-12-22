import type { SqlDatabase, SqlStatement } from '@akasha/core';

export async function firstRowOf<Row>({
  database,
  statement,
  message,
}: {
  database: SqlDatabase;
  statement: SqlStatement;
  message: string;
}): Promise<Row> {
  const row = await database.first<Row>(statement);
  if (row === null) throw new Error(message);
  return row;
}
