import { EntityKind, FactStatus, normalizeText, RelationKind } from '@akasha/core';
import { CAREER_BOX, CLIENT_BOX, boxIdBySlug, seedBoxes, type BoxSeed } from './box-fixture';
import type { SqlDatabase } from '../src/sql-database-port';
import { seedLegacyBoxEntity } from './frozen/legacy-seed';

export type TwoBoxPeople = {
  anaCareerId: number;
  anaClientId: number;
  joaoCareerId: number;
  joaoClientId: number;
  carlosCareerId: number;
  carlosLowerCareerId: number;
  carlosClientId: number;
  acmeCareerId: number;
  acmeClientId: number;
  beatrizClientId: number;
  biaCareerId: number;
};

async function seedCompany({
  database,
  name,
  box,
  fact,
}: {
  database: SqlDatabase;
  name: string;
  box: BoxSeed;
  fact: string;
}): Promise<number> {
  const entityId = await seedLegacyBoxEntity({ database, box, name, fact });
  await database.run({ sql: 'UPDATE entities SET kind = ? WHERE id = ?', params: [EntityKind.Company, entityId] });
  return entityId;
}

async function seedEdge({
  database,
  fromEntityId,
  toEntityId,
  box,
}: {
  database: SqlDatabase;
  fromEntityId: number;
  toEntityId: number;
  box: BoxSeed;
}): Promise<void> {
  const boxId = await boxIdBySlug({ database, slug: box.slug });
  await database.run({
    sql: `INSERT INTO edges (from_entity_id, to_entity_id, relation, label, valid_from, valid_to, confidence, origin_model, status, evidence, source_id, domain, sensitivity, box_id)
      VALUES (?, ?, ?, NULL, '2026-01-01', NULL, 1, 'test', ?, 'quote', ?, ?, ?, ?)`,
    params: [
      fromEntityId,
      toEntityId,
      RelationKind.WorksWith,
      FactStatus.Accepted,
      `source-${box.slug}-Ana Souza`,
      box.domain,
      box.sensitivity,
      boxId,
    ],
  });
}

export async function seedTwoBoxPeople({ database }: { database: SqlDatabase }): Promise<TwoBoxPeople> {
  await seedBoxes({ database, boxes: [CAREER_BOX, CLIENT_BOX] });

  const anaCareerId = await seedLegacyBoxEntity({ database, box: CAREER_BOX, name: 'Ana Souza', fact: 'leads the design team' });
  const anaClientId = await seedLegacyBoxEntity({ database, box: CLIENT_BOX, name: 'Ana Souza', fact: 'signed the contract' });
  const joaoCareerId = await seedLegacyBoxEntity({ database, box: CAREER_BOX, name: 'João', fact: 'joined in 2024' });
  const joaoClientId = await seedLegacyBoxEntity({ database, box: CLIENT_BOX, name: 'João', fact: 'reviewed the scope' });
  const carlosCareerId = await seedLegacyBoxEntity({ database, box: CAREER_BOX, name: 'Carlos Lima', fact: 'mentors the team' });
  const carlosLowerCareerId = await seedLegacyBoxEntity({ database, box: CAREER_BOX, name: 'carlos lima', fact: 'a different Carlos' });
  const carlosClientId = await seedLegacyBoxEntity({ database, box: CLIENT_BOX, name: 'Carlos Lima', fact: 'owns the account' });
  const acmeCareerId = await seedCompany({ database, name: 'Acme Ltda', box: CAREER_BOX, fact: 'is a supplier' });
  const acmeClientId = await seedCompany({ database, name: 'Acme Ltda', box: CLIENT_BOX, fact: 'is the client' });
  const beatrizClientId = await seedLegacyBoxEntity({ database, box: CLIENT_BOX, name: 'Beatriz Souza', fact: 'approves invoices' });
  const biaCareerId = await seedLegacyBoxEntity({ database, box: CAREER_BOX, name: 'Bia Souza', fact: 'works in marketing' });

  const clientBoxId = await boxIdBySlug({ database, slug: CLIENT_BOX.slug });
  await database.run({
    sql: `INSERT INTO entity_aliases (normalized_alias, alias, entity_id, domain, sensitivity, box_id, origin_source_id)
      VALUES (?, ?, ?, ?, ?, ?, ?)`,
    params: [
      normalizeText({ text: 'Bia Souza' }),
      'Bia Souza',
      beatrizClientId,
      CLIENT_BOX.domain,
      CLIENT_BOX.sensitivity,
      clientBoxId,
      `source-${CLIENT_BOX.slug}-Beatriz Souza`,
    ],
  });

  await seedEdge({ database, fromEntityId: anaCareerId, toEntityId: joaoCareerId, box: CAREER_BOX });
  await seedEdge({ database, fromEntityId: anaClientId, toEntityId: carlosClientId, box: CLIENT_BOX });

  return {
    anaCareerId,
    anaClientId,
    joaoCareerId,
    joaoClientId,
    carlosCareerId,
    carlosLowerCareerId,
    carlosClientId,
    acmeCareerId,
    acmeClientId,
    beatrizClientId,
    biaCareerId,
  };
}
