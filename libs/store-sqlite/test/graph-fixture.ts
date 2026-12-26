import { createHash } from 'node:crypto';
import {
  AgentRole,
  CommitmentStatus,
  Domain,
  FactStatus,
  MediaType,
  segmentsOf,
  Sensitivity,
  type GrantScope,
  EntityKind,
  EntityRole,
} from '@akasha/core';
import type { SqlDatabase } from '../src/sql-database-port';
import type { SqlStatement } from '../src/types/sql-database.types';
import { createEntityStatements, insertFactStatements, intakeStatements } from '../src/graph-statements';

export function scopeOf({ role, allowedBoxes = null }: { role: AgentRole; allowedBoxes?: string[] | null }): GrantScope {
  return { role, allowedBoxes };
}

export const NOW = '2026-12-01T00:00:00.000Z';

export type SeedSource = { id: string; text: string; domain: Domain; sensitivity: Sensitivity };

const DEFAULT_BOX_COUNT_PER_DOMAIN = Object.values(Sensitivity).length;

export function boxIdOf({ source }: { source: { domain: Domain; sensitivity: Sensitivity } }): number {
  const domainIndex = Object.values(Domain).indexOf(source.domain);
  return domainIndex * DEFAULT_BOX_COUNT_PER_DOMAIN + Object.values(Sensitivity).indexOf(source.sensitivity) + 1;
}

export const WORK_SOURCE: SeedSource = {
  id: 'source-work',
  text: 'Rafael owns Acme since 2025.',
  domain: Domain.Work,
  sensitivity: Sensitivity.Personal,
};
export const LEGAL_SOURCE: SeedSource = {
  id: 'source-legal',
  text: 'Carla reviews the lease agreement.',
  domain: Domain.Legal,
  sensitivity: Sensitivity.Secret,
};
export const HEALTH_SOURCE: SeedSource = {
  id: 'source-health',
  text: 'Henrique adjusted the dose to 15 mg.',
  domain: Domain.Health,
  sensitivity: Sensitivity.Intimate,
};

export function sourceStatements({ source }: { source: SeedSource }): SqlStatement[] {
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

export async function seedEntity({
  database,
  name,
  aliases,
  source,
}: {
  database: SqlDatabase;
  name: string;
  aliases: string[];
  source: SeedSource;
}): Promise<number> {
  await database.transaction(
    createEntityStatements({
      request: { name, aliases, kind: EntityKind.Person },
      domain: source.domain,
      sensitivity: source.sensitivity,
      boxId: boxIdOf({ source }),
      originSourceId: source.id,
      at: NOW,
      mergeCandidates: [],
      role: EntityRole.None,
    }),
  );
  const row = await database.first<{ id: number }>({
    sql: 'SELECT entity_id AS id FROM entity_names WHERE name = ? AND box_id = ?',
    params: [name, boxIdOf({ source })],
  });
  if (row === null) throw new Error(`Entity not seeded: ${name}`);
  return row.id;
}

export async function seedFact({
  database,
  entityId,
  predicate,
  object,
  validFrom,
  source,
  status = FactStatus.Accepted,
}: {
  database: SqlDatabase;
  entityId: number;
  predicate: string;
  object: string;
  validFrom: string;
  source: SeedSource;
  status?: FactStatus;
}): Promise<void> {
  await database.transaction(
    insertFactStatements({
      entity: { entityId },
      predicate,
      object,
      validFrom,
      confidence: 1,
      originModel: 'test',
      status,
      sourceId: source.id,
      domain: source.domain,
      sensitivity: source.sensitivity,
      boxId: boxIdOf({ source }),
      indexText: `${predicate} ${object}`,
    }),
  );
}

export async function seedCommitment({
  database,
  ownerId,
  description,
  dueDate,
  source,
}: {
  database: SqlDatabase;
  ownerId: number;
  description: string;
  dueDate: string;
  source: SeedSource;
}): Promise<void> {
  await database.run({
    sql: 'INSERT INTO commitments_unified (owner_entity_id, description, due_date, status, source_id, evidence_id, domain, sensitivity, box_id) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)',
    params: [ownerId, description, dueDate, CommitmentStatus.Open, source.id, source.domain, source.sensitivity, boxIdOf({ source })],
  });
}

export async function seedSources({ database, sources }: { database: SqlDatabase; sources: SeedSource[] }): Promise<void> {
  await database.transaction(sources.flatMap((source) => sourceStatements({ source })));
}
