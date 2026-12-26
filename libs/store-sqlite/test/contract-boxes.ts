import { Domain, Sensitivity } from '@akasha/core';
import { archiveBoxStatement, createBoxStatement } from '../src/boxes';
import type { SqlDatabase } from '../src/sql-database-port';
import type { ContractBox } from '../../core/test/contract/entity-repository-contract';

const CONTRACT_AT = '2026-12-20T09:00:00.000Z';

async function boxIdBySlug({ database, slug }: { database: SqlDatabase; slug: string }): Promise<number> {
  const box = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [slug] });
  if (box === null) throw new Error(`Contract box not seeded: ${slug}`);
  return box.id;
}

export async function seedContractBoxes({
  database,
}: {
  database: SqlDatabase;
}): Promise<{ openBox: ContractBox; restrictedBox: ContractBox; archivedBox: ContractBox }> {
  const openSlug = 'contract-open';
  const restrictedSlug = 'contract-restricted';
  const archivedSlug = 'contract-archived';
  await database.transaction([
    createBoxStatement({
      slug: openSlug,
      name: openSlug,
      description: null,
      domain: Domain.Work,
      sensitivity: Sensitivity.Public,
      restricted: false,
      at: CONTRACT_AT,
    }),
    createBoxStatement({
      slug: restrictedSlug,
      name: restrictedSlug,
      description: null,
      domain: Domain.Work,
      sensitivity: Sensitivity.Public,
      restricted: true,
      at: CONTRACT_AT,
    }),
    createBoxStatement({
      slug: archivedSlug,
      name: archivedSlug,
      description: null,
      domain: Domain.Work,
      sensitivity: Sensitivity.Public,
      restricted: false,
      at: CONTRACT_AT,
    }),
  ]);
  const archivedBoxId = await boxIdBySlug({ database, slug: archivedSlug });
  await database.transaction([archiveBoxStatement({ boxId: archivedBoxId, at: CONTRACT_AT })]);
  return {
    openBox: { id: await boxIdBySlug({ database, slug: openSlug }), slug: openSlug },
    restrictedBox: { id: await boxIdBySlug({ database, slug: restrictedSlug }), slug: restrictedSlug },
    archivedBox: { id: archivedBoxId, slug: archivedSlug },
  };
}
