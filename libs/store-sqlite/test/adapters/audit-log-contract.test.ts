import { describe } from 'vitest';
import { Domain, Sensitivity } from '@akasha/core';
import { createBoxStatement } from '../../src/adapters/boxes';
import { runAuditLogContract } from '../../../core/test/contract/audit-log-contract';
import { sqlAuditLog, sqlUnitOfWork, sqlWriteOperation } from '../../src';
import { NodeSqliteDatabase } from './node-sqlite-database';

const CONTRACT_BOX_SLUG = 'contract';
const CONTRACT_AT = '2026-12-20T09:00:00.000Z';

const MISSING_TABLE_SQL = 'SELECT * FROM missing_table';

describe('sqlAuditLog contract', () => {
  runAuditLogContract({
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
        auditLog: sqlAuditLog({ database }),
        boxId: box.id,
        unitOfWork: sqlUnitOfWork({ database }),
        failingOperation: () => sqlWriteOperation({ statements: [{ sql: MISSING_TABLE_SQL, params: [] }] }),
        storedEntryTargets: async () =>
          (await database.all<{ target: string }>({ sql: 'SELECT target_id AS target FROM audit ORDER BY id', params: [] })).map(
            ({ target }) => target,
          ),
      };
    },
  });
});
