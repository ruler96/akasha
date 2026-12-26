import { createHash } from 'node:crypto';
import {
  EntityKind,
  DATABASE_FALSE,
  DATABASE_TRUE,
  Domain,
  FactStatus,
  MediaType,
  segmentsOf,
  Sensitivity,
  EntityRole,
} from '@akasha/core';
import { createEntityStatements, insertFactStatements, intakeStatements } from '../src/graph-statements';
import type { SqlDatabase } from '../src/sql-database-port';
import { NOW } from './graph-fixture';

export type BoxSeed = { slug: string; domain: Domain; sensitivity: Sensitivity; restricted: boolean; archived: boolean };

export const CAREER_BOX: BoxSeed = {
  slug: 'career',
  domain: Domain.Work,
  sensitivity: Sensitivity.Personal,
  restricted: false,
  archived: false,
};
export const CLIENT_BOX: BoxSeed = {
  slug: 'client-alpha',
  domain: Domain.Work,
  sensitivity: Sensitivity.Secret,
  restricted: true,
  archived: false,
};
export const OLD_BOX: BoxSeed = {
  slug: 'old-job',
  domain: Domain.Work,
  sensitivity: Sensitivity.Personal,
  restricted: false,
  archived: true,
};
export const CUSTOM_BOXES: BoxSeed[] = [CAREER_BOX, CLIENT_BOX, OLD_BOX];

export async function seedBoxes({ database, boxes }: { database: SqlDatabase; boxes: BoxSeed[] }): Promise<void> {
  await database.transaction(
    boxes.map((box) => ({
      sql: 'INSERT INTO boxes (slug, name, description, domain, sensitivity, restricted, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      params: [box.slug, box.slug, null, box.domain, box.sensitivity, box.restricted ? DATABASE_TRUE : DATABASE_FALSE, NOW],
    })),
  );
  await Promise.all(
    boxes
      .filter((box) => box.archived)
      .map((box) => database.run({ sql: 'UPDATE boxes SET archived_at = ? WHERE slug = ?', params: [NOW, box.slug] })),
  );
}

export async function boxIdBySlug({ database, slug }: { database: SqlDatabase; slug: string }): Promise<number> {
  const row = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [slug] });
  if (row === null) throw new Error(`Box not seeded: ${slug}`);
  return row.id;
}

export async function seedBoxEntity({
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
      request: { name, aliases: [name], kind: EntityKind.Person },
      domain: box.domain,
      sensitivity: box.sensitivity,
      boxId,
      originSourceId: sourceId,
      at: NOW,
      mergeCandidates: [],
      role: EntityRole.None,
    }),
  ]);
  const entity = await database.first<{ id: number }>({
    sql: 'SELECT entity_id AS id FROM entity_names WHERE name = ? AND box_id = ?',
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
