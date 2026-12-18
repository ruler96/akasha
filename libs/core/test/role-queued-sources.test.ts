import { describe, expect, it } from 'vitest';
import { AgentRole, Domain, roleQueuedSourcesStatement, Sensitivity, type SqlDatabase } from '../src';
import { seedBoxEntity, seedBoxes, type BoxSeed } from './box-fixture';
import { NodeSqliteDatabase } from './node-sqlite-database';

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
    roleQueuedSourcesStatement({ scope: { role, allowedBoxes: null }, sourceIds, limit: 10 }),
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
});
