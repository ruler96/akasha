import { Domain, MediaType, segmentsOf, Sensitivity } from '@akasha/core';
import type { SqlDatabase } from '../src/sql-database-port';
import type { SqlStatement } from '../src/types/sql-database.types';
import { intakeStatements } from '../src/graph-statements';

import { createBoxStatement } from '../src/boxes';

const CONTRACT_AT = '2026-12-20T09:00:00.000Z';

async function boxIdBySlug({ database, slug }: { database: SqlDatabase; slug: string }): Promise<number> {
  const box = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [slug] });
  if (box === null) throw new Error(`Contract box not seeded: ${slug}`);
  return box.id;
}

export async function seedBoxWork({
  database,
  slug,
  restricted,
}: {
  database: SqlDatabase;
  slug: string;
  restricted: boolean;
}): Promise<number> {
  await database.transaction([
    createBoxStatement({
      slug,
      name: slug,
      description: null,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      restricted,
      at: CONTRACT_AT,
    }),
  ]);
  return boxIdBySlug({ database, slug });
}

export function sourceIntakeStatements({
  id,
  boxId,
  domain,
  sensitivity,
  injectionSuspected,
}: {
  id: string;
  boxId: number;
  domain: Domain;
  sensitivity: Sensitivity;
  injectionSuspected: boolean;
}): SqlStatement[] {
  return intakeStatements({
    sourceId: id,
    mediaType: MediaType.Note,
    contentHash: id,
    domain,
    sensitivity,
    boxId,
    at: CONTRACT_AT,
    excerpts: segmentsOf({ text: id }),
    title: id,
    occurredAt: null,
    url: null,
    intakeModel: 'test',
    injectionSuspected,
    divergences: [],
    originalDate: null,
    externalReference: null,
  });
}
