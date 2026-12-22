import { createBoxStatement, Domain, Sensitivity } from '@akasha/core';
import { describe } from 'vitest';
import { runHandoffRepositoryContract } from '../../core/test/contract/handoff-repository-contract';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';
import { sqlHandoffRepository, sqlUnitOfWork, sqlWriteOperation } from '../src';

const CONTRACT_BOX_SLUG = 'contract';
const CONTRACT_AT = '2026-12-20T09:00:00.000Z';
const MISSING_TABLE_SQL = 'SELECT * FROM missing_table';

describe('sqlHandoffRepository contract', () => {
  runHandoffRepositoryContract({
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
      const box = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [CONTRACT_BOX_SLUG] });
      if (box === null) throw new Error('Contract box not seeded');
      return {
        repository: sqlHandoffRepository({ database }),
        unitOfWork: sqlUnitOfWork({ database }),
        failingOperation: () => sqlWriteOperation({ statements: [{ sql: MISSING_TABLE_SQL, params: [] }] }),
        boxId: box.id,
        boxSlug: CONTRACT_BOX_SLUG,
      };
    },
  });
});
