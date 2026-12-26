import {
  AgentRole,
  AuditedTable,
  DATABASE_FALSE,
  Domain,
  Sensitivity,
  Tool,
  type GrantScope,
  type AuditEntry,
  type NewHandoff,
  boxScopeOf,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { createBoxStatement } from '../src/boxes';
import { sqlAuditLog, sqlHandoffRepository, sqlUnitOfWork } from '../src';
import { NodeSqliteDatabase } from './node-sqlite-database';

const NOW = '2026-12-20T10:00:00.000Z';
const LATER = '2026-12-20T11:00:00.000Z';
const SINCE = '2026-12-13T00:00:00.000Z';
const OPEN_BOX = 'work-open';
const OTHER_BOX = 'work-other';
const HANDOFF_TITLE = 'Storage port';
const ALL_HANDOFFS = Number.MAX_SAFE_INTEGER;

function ownerScope(): GrantScope {
  return { role: AgentRole.Owner, allowedBoxes: null };
}

function scopeWithoutOpenBox(): GrantScope {
  return { role: AgentRole.Owner, allowedBoxes: [OTHER_BOX] };
}

async function boxIdOf({ database, slug }: { database: NodeSqliteDatabase; slug: string }): Promise<number> {
  const row = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [slug] });
  if (row === null) throw new Error(`Box not seeded: ${slug}`);
  return row.id;
}

function newHandoffOf({ boxId, title, createdAt }: { boxId: number; title: string; createdAt: string }): NewHandoff {
  return {
    title,
    goal: 'Move the handoff storage behind a port',
    currentState: 'Repository written, callers pending',
    decisions: JSON.stringify(['Batch the audit with the write']),
    nextSteps: JSON.stringify(['Switch the tools']),
    openQuestions: JSON.stringify([]),
    sourceIds: JSON.stringify([]),
    model: 'store-test',
    targetHint: null,
    domain: Domain.Work,
    sensitivity: Sensitivity.Personal,
    boxId,
    injectionSuspected: DATABASE_FALSE,
    createdAt,
  };
}

async function seededDatabase(): Promise<NodeSqliteDatabase> {
  const database = new NodeSqliteDatabase();
  await database.transaction(
    [OPEN_BOX, OTHER_BOX].map((slug) =>
      createBoxStatement({
        slug,
        name: slug,
        description: null,
        domain: Domain.Work,
        sensitivity: Sensitivity.Personal,
        restricted: false,
        at: NOW,
      }),
    ),
  );
  return database;
}

function handoffAuditOf({ boxId, target }: { boxId: number; target: string }): AuditEntry {
  return {
    role: AgentRole.Owner,
    action: Tool.CloseHandoff,
    table: AuditedTable.Handoffs,
    target,
    detail: 'handoff closed',
    domain: Domain.Work,
    sensitivity: Sensitivity.Personal,
    boxId,
    at: LATER,
  };
}

describe('sqlHandoffRepository', () => {
  it('lists an inserted handoff to the scope that can see its box, with no pickups yet', async () => {
    const database = await seededDatabase();
    const repository = sqlHandoffRepository({ database });
    const boxId = await boxIdOf({ database, slug: OPEN_BOX });
    const handoffId = await repository.insertHandoff({ handoff: newHandoffOf({ boxId, title: HANDOFF_TITLE, createdAt: NOW }) });

    const listed = await repository.visibleHandoffs({
      boxScope: boxScopeOf({ scope: ownerScope() }),
      beforeId: ALL_HANDOFFS,
      limit: 10,
      since: SINCE,
    });

    expect(
      listed.map((record) => ({ id: record.id, title: record.title, pickupCount: record.pickupCount, boxSlug: record.boxSlug })),
    ).toEqual([{ id: handoffId, title: HANDOFF_TITLE, pickupCount: 0, boxSlug: OPEN_BOX }]);
  });

  it('hides a handoff from a scope whose boxes do not include its box', async () => {
    const database = await seededDatabase();
    const repository = sqlHandoffRepository({ database });
    const boxId = await boxIdOf({ database, slug: OPEN_BOX });
    const handoffId = await repository.insertHandoff({ handoff: newHandoffOf({ boxId, title: HANDOFF_TITLE, createdAt: NOW }) });

    expect(await repository.visibleHandoff({ boxScope: boxScopeOf({ scope: scopeWithoutOpenBox() }), handoffId, since: SINCE })).toBeNull();
    expect(await repository.openHandoffCount({ boxScope: boxScopeOf({ scope: scopeWithoutOpenBox() }), since: SINCE })).toBe(0);
    expect(await repository.openHandoffCount({ boxScope: boxScopeOf({ scope: ownerScope() }), since: SINCE })).toBe(1);
  });

  it('closes earlier open handoffs with the same title in the same box when a new one is written', async () => {
    const database = await seededDatabase();
    const repository = sqlHandoffRepository({ database });
    const boxId = await boxIdOf({ database, slug: OPEN_BOX });
    const firstId = await repository.insertHandoff({ handoff: newHandoffOf({ boxId, title: HANDOFF_TITLE, createdAt: NOW }) });
    await repository.supersedeOpenHandoffs({ boxId, title: HANDOFF_TITLE, at: LATER });
    const secondId = await repository.insertHandoff({ handoff: newHandoffOf({ boxId, title: HANDOFF_TITLE, createdAt: LATER }) });

    const listed = await repository.visibleHandoffs({
      boxScope: boxScopeOf({ scope: ownerScope() }),
      beforeId: ALL_HANDOFFS,
      limit: 10,
      since: SINCE,
    });

    expect(listed.map((record) => record.id)).toEqual([secondId]);
    expect(await repository.visibleHandoff({ boxScope: boxScopeOf({ scope: ownerScope() }), handoffId: firstId, since: SINCE })).toBeNull();
  });

  it('records pickups in order and keeps only the newest ones', async () => {
    const database = await seededDatabase();
    const repository = sqlHandoffRepository({ database });
    const boxId = await boxIdOf({ database, slug: OPEN_BOX });
    const handoffId = await repository.insertHandoff({ handoff: newHandoffOf({ boxId, title: HANDOFF_TITLE, createdAt: NOW }) });
    const unitOfWork = sqlUnitOfWork({ database });
    const auditLog = sqlAuditLog({ database });
    const entry = handoffAuditOf({ boxId, target: String(handoffId) });

    await unitOfWork.commit({
      operations: [
        repository.recordPickupOperation({ handoffId, model: 'first-model', at: LATER, keep: 2 }),
        auditLog.auditOperation({ entry }),
      ],
    });
    await unitOfWork.commit({
      operations: [
        repository.recordPickupOperation({ handoffId, model: 'second-model', at: LATER, keep: 2 }),
        auditLog.auditOperation({ entry }),
      ],
    });
    await unitOfWork.commit({
      operations: [
        repository.recordPickupOperation({ handoffId, model: 'third-model', at: LATER, keep: 2 }),
        auditLog.auditOperation({ entry }),
      ],
    });

    expect(await repository.pickups({ handoffId })).toEqual([
      { model: 'second-model', pickedUpAt: LATER },
      { model: 'third-model', pickedUpAt: LATER },
    ]);
  });

  it('closes a handoff and writes its audit row in one committed batch', async () => {
    const database = await seededDatabase();
    const repository = sqlHandoffRepository({ database });
    const boxId = await boxIdOf({ database, slug: OPEN_BOX });
    const handoffId = await repository.insertHandoff({ handoff: newHandoffOf({ boxId, title: HANDOFF_TITLE, createdAt: NOW }) });

    await sqlUnitOfWork({ database }).commit({
      operations: [
        repository.closeOperation({ boxScope: boxScopeOf({ scope: ownerScope() }), handoffId, at: LATER }),
        sqlAuditLog({ database }).auditOperation({ entry: handoffAuditOf({ boxId, target: String(handoffId) }) }),
      ],
    });

    expect(await repository.visibleHandoff({ boxScope: boxScopeOf({ scope: ownerScope() }), handoffId, since: SINCE })).toBeNull();
    expect(
      await database.all<{ action: string; target: string }>({ sql: 'SELECT action, target_id AS target FROM audit', params: [] }),
    ).toEqual([{ action: Tool.CloseHandoff, target: String(handoffId) }]);
  });
});
