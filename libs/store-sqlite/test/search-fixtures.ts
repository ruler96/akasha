import { createHash } from 'node:crypto';
import { createBoxStatement } from '../src/boxes';
import { AgentRole, Domain, MediaType, segmentsOf, Sensitivity, type GrantScope } from '@akasha/core';
import { intakeStatements } from '../src/graph-statements';
import type { SqlDatabase } from '../src/sql-database-port';
import type { NodeSqliteDatabase } from './node-sqlite-database';

export const NOW = '2026-12-01T00:00:00.000Z';

export type SearchBox = { slug: string; domain: Domain; sensitivity: Sensitivity; restricted: boolean };

export const CAREER_BOX: SearchBox = { slug: 'career', domain: Domain.Work, sensitivity: Sensitivity.Personal, restricted: false };
export const CLIENT_BOX: SearchBox = { slug: 'client-alpha', domain: Domain.Work, sensitivity: Sensitivity.Secret, restricted: true };

export async function seedBoxes({ database, boxes }: { database: SqlDatabase; boxes: SearchBox[] }): Promise<void> {
  await database.transaction(
    boxes.map((box) =>
      createBoxStatement({
        slug: box.slug,
        name: box.slug,
        description: null,
        domain: box.domain,
        sensitivity: box.sensitivity,
        restricted: box.restricted,
        at: NOW,
      }),
    ),
  );
}

export async function boxIdBySlug({ database, slug }: { database: SqlDatabase; slug: string }): Promise<number> {
  const row = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [slug] });
  if (row === null) throw new Error(`Box not seeded: ${slug}`);
  return row.id;
}

export function scopeOf({ role, allowedBoxes = null }: { role: AgentRole; allowedBoxes?: string[] | null }): GrantScope {
  return { role, allowedBoxes };
}

export async function seedSource({
  database,
  sourceId,
  box,
  title,
  text,
}: {
  database: NodeSqliteDatabase;
  sourceId: string;
  box: SearchBox;
  title: string;
  text: string;
}): Promise<void> {
  await database.transaction(
    intakeStatements({
      sourceId,
      mediaType: MediaType.Note,
      contentHash: createHash('sha256').update(text).digest('hex'),
      domain: box.domain,
      sensitivity: box.sensitivity,
      boxId: await boxIdBySlug({ database, slug: box.slug }),
      at: NOW,
      excerpts: segmentsOf({ text }),
      title,
      occurredAt: null,
      url: null,
      intakeModel: 'test',
      injectionSuspected: false,
      divergences: [],
      originalDate: null,
      externalReference: null,
    }),
  );
}
