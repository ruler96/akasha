import { Domain, MediaType, Sensitivity } from '@akasha/core';
import { intakeStatements } from '../../src/adapters/graph-statements';
import { NodeSqliteDatabase } from './node-sqlite-database';
import { createBoxStatement } from '../../src/adapters/boxes';

const NOW = '2026-12-20T10:00:00.000Z';
export const BOX_SLUG = 'work-open';

export async function databaseWithBox(): Promise<NodeSqliteDatabase> {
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

export async function seedSource({
  database,
  sourceId,
  boxSlug = BOX_SLUG,
}: {
  database: NodeSqliteDatabase;
  sourceId: string;
  boxSlug?: string;
}): Promise<void> {
  const box = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [boxSlug] });
  if (box === null) throw new Error(`Box not seeded: ${boxSlug}`);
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
