import { describe, expect, it } from 'vitest';
import {
  AgentRole,
  boxScopeOf,
  DATABASE_TRUE,
  Domain,
  enrichmentEligibilityOf,
  sourceEligibilityOf,
  Sensitivity,
  unverifiedSourceEligibilityOf,
  type SourceEligibility,
} from '@akasha/core';
import { boxIdBySlug, seedBoxEntity, seedBoxes, type BoxSeed } from './box-fixture';
import { NodeSqliteDatabase } from './node-sqlite-database';
import type { SqlDatabase } from '../src/sql-database-port';
import { roleQueuedSourcesStatement, roleRecentSourcesStatement, rolePendingStatement } from '../src/role-statements';
import { rolePendingCountStatement } from '../src/harness-statements';
import { unverifiedSourcesStatement } from '../src/verification-repository';

const VAULT: BoxSeed = { slug: 'vault', domain: Domain.Work, sensitivity: Sensitivity.Personal, restricted: true, archived: false };
const OPEN: BoxSeed = { slug: 'open', domain: Domain.Work, sensitivity: Sensitivity.Personal, restricted: false, archived: false };

async function queuedIdsOf({
  database,
  role,
  sourceIds,
}: {
  database: SqlDatabase;
  role: AgentRole;
  sourceIds: string[];
}): Promise<string[]> {
  const rows = await database.all<{ itemId: string }>(
    roleQueuedSourcesStatement({
      boxScope: boxScopeOf({ scope: { role, allowedBoxes: null } }),
      sourceIds,
      eligibility: enrichmentEligibilityOf(),
      limit: 10,
    }),
  );
  return rows.map((row) => row.itemId);
}

describe('roleQueuedSourcesStatement', () => {
  it('names only the queued sources the role can reach, in the order asked, and never a restricted box for a role that cannot reach it', async () => {
    const database = new NodeSqliteDatabase();
    await seedBoxes({ database, boxes: [VAULT, OPEN] });
    await seedBoxEntity({ database, box: OPEN, name: 'Open', fact: 'is open' });
    await seedBoxEntity({ database, box: VAULT, name: 'Vault', fact: 'is restricted' });
    const openId = 'source-open-Open';
    const vaultId = 'source-vault-Vault';
    expect(await queuedIdsOf({ database, role: AgentRole.Mentor, sourceIds: [vaultId, openId] })).toEqual([openId]);
    expect(await queuedIdsOf({ database, role: AgentRole.Owner, sourceIds: [vaultId, openId] })).toEqual([vaultId, openId]);
  });

  it('names no source that is superseded or flagged for injection, even to the owner', async () => {
    const database = new NodeSqliteDatabase();
    await seedBoxes({ database, boxes: [OPEN] });
    await seedBoxEntity({ database, box: OPEN, name: 'Flagged', fact: 'carries injected text' });
    await seedBoxEntity({ database, box: OPEN, name: 'Old', fact: 'was replaced' });
    await database.run({ sql: 'UPDATE sources SET injection_suspected = ? WHERE id = ?', params: [DATABASE_TRUE, 'source-open-Flagged'] });
    await database.run({ sql: "UPDATE sources SET superseded_by = 'source-open-Flagged' WHERE id = ?", params: ['source-open-Old'] });
    expect(await queuedIdsOf({ database, role: AgentRole.Owner, sourceIds: ['source-open-Flagged', 'source-open-Old'] })).toEqual([]);
  });
});

describe('the queue and the brief leave out flagged and superseded sources', () => {
  it('rolePendingStatement names no source flagged for injection', async () => {
    const database = new NodeSqliteDatabase();
    await seedBoxes({ database, boxes: [OPEN] });
    await seedBoxEntity({ database, box: OPEN, name: 'Flagged', fact: 'carries injected text' });
    await seedBoxEntity({ database, box: OPEN, name: 'Clean', fact: 'is harmless' });
    await database.run({ sql: 'UPDATE sources SET injection_suspected = ? WHERE id = ?', params: [DATABASE_TRUE, 'source-open-Flagged'] });
    const rows = await database.all<{ itemId: string }>(
      rolePendingStatement({
        boxScope: boxScopeOf({ scope: { role: AgentRole.Owner, allowedBoxes: null } }),
        eligibility: enrichmentEligibilityOf(),
        limit: 10,
      }),
    );
    expect(rows.map((row) => row.itemId)).toEqual(['source-open-Clean']);
  });

  it('roleRecentSourcesStatement names no source flagged for injection or superseded', async () => {
    const database = new NodeSqliteDatabase();
    await seedBoxes({ database, boxes: [OPEN] });
    await seedBoxEntity({ database, box: OPEN, name: 'Flagged', fact: 'carries injected text' });
    await seedBoxEntity({ database, box: OPEN, name: 'Old', fact: 'was replaced' });
    await seedBoxEntity({ database, box: OPEN, name: 'Clean', fact: 'is harmless' });
    await database.run({ sql: 'UPDATE sources SET injection_suspected = ? WHERE id = ?', params: [DATABASE_TRUE, 'source-open-Flagged'] });
    await database.run({ sql: "UPDATE sources SET superseded_by = 'x' WHERE id = ?", params: ['source-open-Old'] });
    const rows = await database.all<{ title: string }>(
      roleRecentSourcesStatement({
        boxScope: boxScopeOf({ scope: { role: AgentRole.Owner, allowedBoxes: null } }),
        boxId: await boxIdBySlug({ database, slug: OPEN.slug }),
        sourceEligibility: sourceEligibilityOf(),
        limit: 10,
      }),
    );
    expect(rows.map((row) => row.title)).toEqual(['source-open-Clean']);
  });
});

describe('the sources index', () => {
  it('indexes sources by box and ingestion time for the brief', async () => {
    const database = new NodeSqliteDatabase();
    const indexes = await database.all<{ name: string }>({
      sql: "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'sources'",
      params: [],
    });
    expect(indexes.map((index) => index.name)).toContain('sources_by_box_ingested');
  });
});

describe('the caller decides which enrichment and source states count', () => {
  const OWNER_SCOPE = boxScopeOf({ scope: { role: AgentRole.Owner, allowedBoxes: null } });

  async function seedFlaggedAndReplaced(database: SqlDatabase): Promise<void> {
    await seedBoxes({ database, boxes: [OPEN] });
    await seedBoxEntity({ database, box: OPEN, name: 'Flagged', fact: 'carries injected text' });
    await seedBoxEntity({ database, box: OPEN, name: 'Old', fact: 'was replaced' });
    await seedBoxEntity({ database, box: OPEN, name: 'Clean', fact: 'is harmless' });
    await database.run({ sql: 'UPDATE sources SET injection_suspected = ? WHERE id = ?', params: [DATABASE_TRUE, 'source-open-Flagged'] });
    await database.run({ sql: "UPDATE sources SET superseded_by = 'x' WHERE id = ?", params: ['source-open-Old'] });
  }

  it('rolePendingCountStatement counts only the clean item under the enrichment policy', async () => {
    const database = new NodeSqliteDatabase();
    await seedFlaggedAndReplaced(database);
    const row = await database.first<{ count: number }>(
      rolePendingCountStatement({ boxScope: OWNER_SCOPE, eligibility: enrichmentEligibilityOf() }),
    );
    expect(row?.count).toBe(1);
  });

  it('unverifiedSourcesStatement keeps a flagged source under its own policy and drops it under the enrichment policy', async () => {
    const database = new NodeSqliteDatabase();
    await seedFlaggedAndReplaced(database);
    const idsUnder = async (sourceEligibility: SourceEligibility) =>
      (
        await database.all<{ sourceId: string }>(
          unverifiedSourcesStatement({
            boxScope: OWNER_SCOPE,
            boxSlug: null,
            sourceIds: [],
            afterSourceId: null,
            includeUnrecorded: true,
            sourceEligibility,
            limit: 10,
          }),
        )
      ).map((row) => row.sourceId);
    expect(await idsUnder(unverifiedSourceEligibilityOf())).toEqual(['source-open-Clean', 'source-open-Flagged']);
    expect(await idsUnder(sourceEligibilityOf())).toEqual(['source-open-Clean']);
  });
});
