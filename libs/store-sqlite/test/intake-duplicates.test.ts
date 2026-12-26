import { AgentRole, Domain, MediaType, NotImportedReason, Sensitivity, type GrantScope, boxScopeOf } from '@akasha/core';
import { intakeStatements } from '../src/graph-statements';
import { describe, expect, it } from 'vitest';
import { sqlIntakeDuplicates } from '../src';
import { createBoxStatement } from '../src/boxes';
import { NodeSqliteDatabase } from './node-sqlite-database';

const NOW = '2026-12-20T10:00:00.000Z';
const OPEN_BOX = 'work-open';
const VAULT_BOX = 'work-vault';
const SHARED_SHA = 'd'.repeat(64);
const FIRST_HASH = 'a'.repeat(64);
const SECOND_HASH = 'b'.repeat(64);

function scopeOf({ allowedBoxes }: { allowedBoxes: string[] | null }): GrantScope {
  return { role: AgentRole.Owner, allowedBoxes };
}

async function boxIdOf({ database, slug }: { database: NodeSqliteDatabase; slug: string }): Promise<number> {
  const row = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [slug] });
  if (row === null) throw new Error(`Box not seeded: ${slug}`);
  return row.id;
}

async function seedSource({
  database,
  sourceId,
  slug,
  contentHash,
  externalReference,
}: {
  database: NodeSqliteDatabase;
  sourceId: string;
  slug: string;
  contentHash: string;
  externalReference: string;
}): Promise<void> {
  const boxId = await boxIdOf({ database, slug });
  await database.transaction(
    intakeStatements({
      sourceId,
      mediaType: MediaType.Note,
      contentHash,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      boxId,
      at: NOW,
      excerpts: [],
      title: sourceId,
      occurredAt: null,
      url: null,
      intakeModel: 'store-test',
      injectionSuspected: false,
      divergences: [],
      originalDate: null,
      externalReference,
    }),
  );
}

async function seededDatabase(): Promise<NodeSqliteDatabase> {
  const database = new NodeSqliteDatabase();
  await database.transaction([
    createBoxStatement({
      slug: OPEN_BOX,
      name: OPEN_BOX,
      description: null,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      restricted: false,
      at: NOW,
    }),
    createBoxStatement({
      slug: VAULT_BOX,
      name: VAULT_BOX,
      description: null,
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      restricted: true,
      at: NOW,
    }),
  ]);
  await seedSource({ database, sourceId: 'first-open', slug: OPEN_BOX, contentHash: FIRST_HASH, externalReference: 'shared-reference' });
  await seedSource({ database, sourceId: 'first-vault', slug: VAULT_BOX, contentHash: FIRST_HASH, externalReference: 'shared-reference' });
  await seedSource({
    database,
    sourceId: 'second-open',
    slug: OPEN_BOX,
    contentHash: SECOND_HASH,
    externalReference: 'second-open-reference',
  });
  await seedSource({
    database,
    sourceId: 'second-vault',
    slug: VAULT_BOX,
    contentHash: SECOND_HASH,
    externalReference: 'second-vault-reference',
  });
  const openId = await boxIdOf({ database, slug: OPEN_BOX });
  const vaultId = await boxIdOf({ database, slug: VAULT_BOX });
  await [openId, vaultId].reduce(async (previous, boxId) => {
    await previous;
    await database.run({
      sql: `INSERT INTO not_imported (box_id, domain, sensitivity, sha256, name, mime, size, reason, detail, recorded_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        boxId,
        Domain.Work,
        Sensitivity.Personal,
        SHARED_SHA,
        'foto.heic',
        'image/heic',
        2048,
        NotImportedReason.NotSupportedYet,
        null,
        NOW,
      ],
    });
  }, Promise.resolve());
  return database;
}

describe('sqlIntakeDuplicates', () => {
  it('reports the duplicates visible to the owner scope, with each box', async () => {
    const intake = sqlIntakeDuplicates({ database: await seededDatabase() });
    const report = await intake.report({ boxScope: boxScopeOf({ scope: scopeOf({ allowedBoxes: null }) }), limit: 10 });
    expect(report.contentHashes.count).toBe(2);
    expect(report.externalReferences.count).toBe(1);
    expect(report.notImported.count).toBe(1);
    expect(report.externalReferences.groups[0]?.boxSlugs.sort()).toEqual([OPEN_BOX, VAULT_BOX].sort());
    expect(report.notImported.groups[0]?.boxSlugs.sort()).toEqual([OPEN_BOX, VAULT_BOX].sort());
  });

  it('shows no group that includes a box outside the scope, and counts exclude it', async () => {
    const intake = sqlIntakeDuplicates({ database: await seededDatabase() });
    const report = await intake.report({ boxScope: boxScopeOf({ scope: scopeOf({ allowedBoxes: [OPEN_BOX] }) }), limit: 10 });
    expect(report.contentHashes.count).toBe(0);
    expect(report.externalReferences.count).toBe(0);
    expect(report.notImported.count).toBe(0);
    expect(JSON.stringify(report)).not.toContain(VAULT_BOX);
    expect(JSON.stringify(report)).not.toContain('first-vault');
  });

  it('bounds each section with the limit and keeps the full count', async () => {
    const intake = sqlIntakeDuplicates({ database: await seededDatabase() });
    const report = await intake.report({ boxScope: boxScopeOf({ scope: scopeOf({ allowedBoxes: null }) }), limit: 1 });
    expect(report.contentHashes.groups).toHaveLength(1);
    expect(report.contentHashes.count).toBe(2);
  });
});
