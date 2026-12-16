import { createHash } from 'node:crypto';
import {
  AgentRole,
  CommitmentStatus,
  createEntityStatements,
  Domain,
  FactStatus,
  insertFactStatements,
  intakeStatements,
  MediaType,
  segmentsOf,
  Sensitivity,
  type SqlDatabase,
  type SqlStatement,
} from '../src';

export const NOW = '2026-12-01T00:00:00.000Z';

export type SeedSource = { id: string; text: string; domain: Domain; sensitivity: Sensitivity };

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
    at: NOW,
    excerpts: segmentsOf({ text: source.text }),
    title: source.id,
    occurredAt: null,
    url: null,
    intakeModel: 'test',
    injectionSuspected: false,
    divergences: [],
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
      request: { name, aliases },
      domain: source.domain,
      sensitivity: source.sensitivity,
      originSourceId: source.id,
    }),
  );
  const row = await database.first<{ id: number }>({
    sql: 'SELECT id FROM entities WHERE canonical_name = ? AND domain = ? AND sensitivity = ?',
    params: [name, source.domain, source.sensitivity],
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
    sql: 'INSERT INTO commitments (owner_entity_id, description, due_date, status, source_id, evidence_id, domain, sensitivity) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)',
    params: [ownerId, description, dueDate, CommitmentStatus.Open, source.id, source.domain, source.sensitivity],
  });
}

export async function seedSources({ database, sources }: { database: SqlDatabase; sources: SeedSource[] }): Promise<void> {
  await database.transaction(sources.flatMap((source) => sourceStatements({ source })));
}
