import { Domain, Sensitivity } from '@akasha/core';
import { describe } from 'vitest';
import { runEntityRepositoryContract } from '../../core/test/contract/entity-repository-contract';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';
import { seedSources } from '../../core/test/graph-fixture';
import { sqlEntityRepository, sqlUnitOfWork, sqlWriteOperation } from '../src';
import { seedContractBoxes } from './contract-boxes';

const ORIGIN_SOURCE = { id: 'source-contract', text: 'Contract source.', domain: Domain.Work, sensitivity: Sensitivity.Public };
const MISSING_TABLE_SQL = 'SELECT * FROM missing_table';

describe('sqlEntityRepository contract', () => {
  runEntityRepositoryContract({
    createFixture: async () => {
      const database = new NodeSqliteDatabase();
      await seedSources({ database, sources: [ORIGIN_SOURCE] });
      const { openBox, restrictedBox, archivedBox } = await seedContractBoxes({ database });
      return {
        repository: sqlEntityRepository({ database }),
        unitOfWork: sqlUnitOfWork({ database }),
        failingOperation: () => sqlWriteOperation({ statements: [{ sql: MISSING_TABLE_SQL, params: [] }] }),
        openBox,
        restrictedBox,
        archivedBox,
      };
    },
  });
});
