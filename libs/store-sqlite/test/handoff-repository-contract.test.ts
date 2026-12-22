import { describe } from 'vitest';
import { runHandoffRepositoryContract } from '../../core/test/contract/handoff-repository-contract';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';
import { sqlHandoffRepository, sqlUnitOfWork, sqlWriteOperation } from '../src';
import { seedContractBoxes } from './contract-boxes';

const MISSING_TABLE_SQL = 'SELECT * FROM missing_table';

describe('sqlHandoffRepository contract', () => {
  runHandoffRepositoryContract({
    createFixture: async () => {
      const database = new NodeSqliteDatabase();
      const { openBox, restrictedBox, archivedBox } = await seedContractBoxes({ database });
      return {
        repository: sqlHandoffRepository({ database }),
        unitOfWork: sqlUnitOfWork({ database }),
        failingOperation: () => sqlWriteOperation({ statements: [{ sql: MISSING_TABLE_SQL, params: [] }] }),
        openBox,
        restrictedBox,
        archivedBox,
      };
    },
  });
});
