import type { SqlDatabase } from './sql-database-port';
import type { SqlStatement } from './types/sql-database.types';
import { type UnitOfWork, type WriteOperation } from '@akasha/core';

const UNPLANNED_OPERATION_MESSAGE = 'The SQLite unit of work only commits operations planned by sqlWriteOperation';

const statementsOfOperation = new WeakMap<WriteOperation, SqlStatement[]>();

export function sqlWriteOperation({ statements }: { statements: SqlStatement[] }): WriteOperation {
  const operation: WriteOperation = {};
  statementsOfOperation.set(operation, statements);
  return operation;
}

function statementsOf({ operation }: { operation: WriteOperation }): SqlStatement[] {
  const statements = statementsOfOperation.get(operation);
  if (statements === undefined) throw new Error(UNPLANNED_OPERATION_MESSAGE);
  return statements;
}

export function sqlUnitOfWork({ database }: { database: SqlDatabase }): UnitOfWork {
  return {
    commit: async ({ operations }) => {
      const statements = operations.flatMap((operation) => statementsOf({ operation }));
      await database.transaction(statements);
    },
  };
}
