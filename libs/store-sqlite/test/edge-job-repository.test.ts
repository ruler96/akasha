import { createBoxStatement, Domain, intakeStatements, MediaType, Sensitivity, type EdgeJobRepository } from '@akasha/core';
import { describe } from 'vitest';
import { runEdgeJobRepositoryContract } from '../../core/test/contract/edge-job-repository-contract';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';
import { sqlEdgeJobRepository, sqlUnitOfWork } from '../src';

const NOW = '2026-12-20T10:00:00.000Z';
const BOX_SLUG = 'work-open';

async function databaseWithBox(): Promise<NodeSqliteDatabase> {
  const database = new NodeSqliteDatabase();
  await database.transaction([
    createBoxStatement({
      slug: BOX_SLUG,
      name: BOX_SLUG,
      description: null,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      restricted: false,
      at: NOW,
    }),
  ]);
  return database;
}

async function seedSource({ database, sourceId }: { database: NodeSqliteDatabase; sourceId: string }): Promise<void> {
  const box = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [BOX_SLUG] });
  if (box === null) throw new Error(`Box not seeded: ${BOX_SLUG}`);
  await database.transaction(
    intakeStatements({
      sourceId,
      mediaType: MediaType.Note,
      contentHash: sourceId.padEnd(64, '0'),
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      boxId: box.id,
      at: NOW,
      excerpts: [],
      title: sourceId,
      occurredAt: null,
      url: null,
      intakeModel: 'store-test',
      injectionSuspected: false,
      divergences: [],
      originalDate: null,
      externalReference: null,
    }),
  );
}

describe('sqlEdgeJobRepository', () => {
  runEdgeJobRepositoryContract({
    createFixture: async () => {
      const database = await databaseWithBox();
      const repository: EdgeJobRepository = sqlEdgeJobRepository({ database });
      return { repository, unitOfWork: sqlUnitOfWork({ database }), seedSource: ({ sourceId }) => seedSource({ database, sourceId }) };
    },
  });
});
