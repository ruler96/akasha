import { describe } from 'vitest';
import { runUnitOfWorkContract } from '../../core/test/contract/unit-of-work-contract';
import { sqlUnitOfWork, sqlWriteOperation } from '../src';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';

const CONTRACT_TABLE_SQL = 'CREATE TABLE contract_rows (key TEXT PRIMARY KEY NOT NULL)';
const INSERT_SQL = 'INSERT INTO contract_rows (key) VALUES (?)';

describe('sqlUnitOfWork', () => {
  runUnitOfWorkContract({
    createFixture: async () => {
      const database = new NodeSqliteDatabase();
      await database.run({ sql: CONTRACT_TABLE_SQL, params: [] });
      return {
        unitOfWork: sqlUnitOfWork({ database }),
        insertOperation: ({ key }) => sqlWriteOperation({ statements: [{ sql: INSERT_SQL, params: [key] }] }),
        failingOperation: () => sqlWriteOperation({ statements: [{ sql: INSERT_SQL, params: [null] }] }),
        storedKeys: async () =>
          (await database.all<{ key: string }>({ sql: 'SELECT key FROM contract_rows', params: [] })).map(({ key }) => key),
      };
    },
  });
});
