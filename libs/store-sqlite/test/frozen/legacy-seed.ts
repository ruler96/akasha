import { createHash } from 'node:crypto';
import { FactStatus, MediaType, segmentsOf } from '@akasha/core';
import { boxIdBySlug, type BoxSeed } from '../box-fixture';
import { boxIdOf, NOW, type SeedSource } from '../graph-fixture';
import type { SqlDatabase } from '../../src/sql-database-port';
import type { SqlStatement } from '../../src/types/sql-database.types';
import { createEntityStatements, insertFactStatements, intakeStatements } from './graph-statements-before-unified';

export function legacySourceStatements({ source }: { source: SeedSource }): SqlStatement[] {
  return intakeStatements({
    sourceId: source.id,
    mediaType: MediaType.Note,
    contentHash: createHash('sha256').update(source.text).digest('hex'),
    domain: source.domain,
    sensitivity: source.sensitivity,
    boxId: boxIdOf({ source }),
    at: NOW,
    excerpts: segmentsOf({ text: source.text }),
    title: source.id,
    occurredAt: null,
    url: null,
    intakeModel: 'test',
    injectionSuspected: false,
    divergences: [],
    originalDate: null,
    externalReference: null,
  });
}

export async function seedLegacyBoxEntity({
  database,
  box,
  name,
  fact,
}: {
  database: SqlDatabase;
  box: BoxSeed;
  name: string;
  fact: string;
}): Promise<number> {
  const boxId = await boxIdBySlug({ database, slug: box.slug });
  const sourceId = `source-${box.slug}-${name}`;
  const text = `${name} ${fact}`;
  await database.transaction([
    ...intakeStatements({
      sourceId,
      mediaType: MediaType.Note,
      contentHash: createHash('sha256').update(text).digest('hex'),
      domain: box.domain,
      sensitivity: box.sensitivity,
      boxId,
      at: NOW,
      excerpts: segmentsOf({ text }),
      title: sourceId,
      occurredAt: null,
      url: null,
      intakeModel: 'test',
      injectionSuspected: false,
      divergences: [],
      originalDate: null,
      externalReference: null,
    }),
    ...createEntityStatements({
      request: { name, aliases: [name] },
      domain: box.domain,
      sensitivity: box.sensitivity,
      boxId,
      originSourceId: sourceId,
    }),
  ]);
  const entity = await database.first<{ id: number }>({
    sql: 'SELECT id FROM entities WHERE canonical_name = ? AND box_id = ?',
    params: [name, boxId],
  });
  if (entity === null) throw new Error(`Entity not seeded: ${name}`);
  await database.transaction(
    insertFactStatements({
      entity: { entityId: entity.id },
      predicate: 'note',
      object: fact,
      validFrom: '2026-01-01',
      confidence: 1,
      originModel: 'test',
      status: FactStatus.Accepted,
      sourceId,
      domain: box.domain,
      sensitivity: box.sensitivity,
      boxId,
      indexText: text,
    }),
  );
  return entity.id;
}
