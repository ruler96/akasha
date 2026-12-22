import { createBoxStatement, Domain, Sensitivity } from '@akasha/core';
import { describe } from 'vitest';
import { runEntityRepositoryContract } from '../../core/test/contract/entity-repository-contract';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';
import { seedSources } from '../../core/test/graph-fixture';
import { sqlEntityRepository, sqlUnitOfWork, sqlWriteOperation } from '../src';

const CONTRACT_BOX_SLUG = 'contract';
const CONTRACT_AT = '2026-12-20T09:00:00.000Z';
const ORIGIN_SOURCE = { id: 'source-contract', text: 'Contract source.', domain: Domain.Work, sensitivity: Sensitivity.Public };
const MISSING_TABLE_SQL = 'SELECT * FROM missing_table';

describe('sqlEntityRepository contract', () => {
  runEntityRepositoryContract({
    createFixture: async () => {
      const database = new NodeSqliteDatabase();
      await database.transaction([
        createBoxStatement({
          slug: CONTRACT_BOX_SLUG,
          name: CONTRACT_BOX_SLUG,
          description: null,
          domain: Domain.Work,
          sensitivity: Sensitivity.Public,
          restricted: false,
          at: CONTRACT_AT,
        }),
      ]);
      await seedSources({ database, sources: [ORIGIN_SOURCE] });
      const box = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [CONTRACT_BOX_SLUG] });
      if (box === null) throw new Error('Contract box not seeded');
      return {
        repository: sqlEntityRepository({ database }),
        unitOfWork: sqlUnitOfWork({ database }),
        failingOperation: () => sqlWriteOperation({ statements: [{ sql: MISSING_TABLE_SQL, params: [] }] }),
        boxId: box.id,
      };
    },
  });
});
