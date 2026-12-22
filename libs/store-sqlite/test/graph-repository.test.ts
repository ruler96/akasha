import { AgentRole, EntityKind, FactStatus, RelationKind, Tool, AuditedTable, targetOfEntity, type AuditEntry } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { sqlAuditLog, sqlGraphRepository, sqlUnitOfWork } from '../src';
import { WORK_SOURCE, boxIdOf, NOW, seedEntity, seedFact, seedSources } from '../../core/test/graph-fixture';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';

const LATER = '2026-12-20T11:00:00.000Z';
const ROLE = AgentRole.Owner;

function auditEntryOf({ factId, action, detail }: { factId: number; action: Tool; detail: string }): AuditEntry {
  return {
    role: ROLE,
    action,
    table: AuditedTable.Facts,
    target: String(factId),
    detail,
    domain: WORK_SOURCE.domain,
    sensitivity: WORK_SOURCE.sensitivity,
    boxId: boxIdOf({ source: WORK_SOURCE }),
    at: LATER,
  };
}

async function auditCount({ database, target }: { database: NodeSqliteDatabase; target: string }): Promise<number> {
  const row = await database.first<{ total: number }>({
    sql: 'SELECT COUNT(*) AS total FROM audit WHERE target_id = ?',
    params: [target],
  });
  return row === null ? 0 : row.total;
}

describe('sqlGraphRepository', () => {
  it('merges one entity into another as one unit with its audit row', async () => {
    const database = new NodeSqliteDatabase();
    await seedSources({ database, sources: [WORK_SOURCE] });
    const fromEntityId = await seedEntity({ database, name: 'Rafael', aliases: [], source: WORK_SOURCE });
    const intoEntityId = await seedEntity({ database, name: 'Rafael Lima', aliases: [], source: WORK_SOURCE });
    const unitOfWork = sqlUnitOfWork({ database });
    const graphRepository = sqlGraphRepository();
    const auditLog = sqlAuditLog({ database });

    await unitOfWork.commit({
      operations: [
        graphRepository.mergeEntitiesOperation({ fromEntityId, intoEntityId }),
        auditLog.auditOperation({
          entry: {
            role: ROLE,
            action: Tool.MergeEntities,
            table: AuditedTable.Entities,
            target: `${fromEntityId}->${intoEntityId}`,
            detail: 'entities merged',
            domain: WORK_SOURCE.domain,
            sensitivity: WORK_SOURCE.sensitivity,
            boxId: boxIdOf({ source: WORK_SOURCE }),
            at: LATER,
          },
        }),
      ],
    });

    expect(await database.first({ sql: 'SELECT id FROM entities WHERE id = ?', params: [fromEntityId] })).toBeNull();
    expect(await auditCount({ database, target: `${fromEntityId}->${intoEntityId}` })).toBe(1);
  });

  it('reviews a proposed fact and writes the audit row in the same unit', async () => {
    const database = new NodeSqliteDatabase();
    await seedSources({ database, sources: [WORK_SOURCE] });
    const entityId = await seedEntity({ database, name: 'Rafael', aliases: [], source: WORK_SOURCE });
    await seedFact({
      database,
      entityId,
      predicate: 'works_at',
      object: 'Acme',
      validFrom: NOW,
      source: WORK_SOURCE,
      status: FactStatus.Proposed,
    });
    const factRow = await database.first<{ id: number }>({ sql: 'SELECT id FROM facts WHERE subject_entity_id = ?', params: [entityId] });
    if (factRow === null) throw new Error('Fact not seeded');
    const factId = factRow.id;

    await sqlUnitOfWork({ database }).commit({
      operations: [
        sqlGraphRepository().reviewFactOperation({ factId, status: FactStatus.Accepted }),
        sqlAuditLog({ database }).auditOperation({ entry: auditEntryOf({ factId, action: Tool.ReviewFact, detail: FactStatus.Accepted }) }),
      ],
    });

    expect(await database.first({ sql: 'SELECT status FROM facts WHERE id = ?', params: [factId] })).toEqual({
      status: FactStatus.Accepted,
    });
    expect(await auditCount({ database, target: String(factId) })).toBe(1);
  });

  it('submits a classification: proposed facts, edges and the queue item done in one unit', async () => {
    const database = new NodeSqliteDatabase();
    await seedSources({ database, sources: [WORK_SOURCE] });
    const fromEntityId = await seedEntity({ database, name: 'Rafael', aliases: [], source: WORK_SOURCE });
    const toEntityId = await seedEntity({ database, name: 'Carla', aliases: [], source: WORK_SOURCE });
    const boxId = boxIdOf({ source: WORK_SOURCE });
    const entity = { entityId: fromEntityId, name: 'Rafael', kind: EntityKind.Person, boxId };

    await sqlUnitOfWork({ database }).commit({
      operations: [
        sqlGraphRepository().submitClassificationOperation({
          sourceId: WORK_SOURCE.id,
          facts: [{ predicate: 'works_at', object: 'Acme', validFrom: NOW, confidence: 0.9 }],
          entities: [targetOfEntity({ entity })],
          model: 'test-model',
          domain: WORK_SOURCE.domain,
          sensitivity: WORK_SOURCE.sensitivity,
          boxId,
          edges: [
            {
              from: { entityId: fromEntityId },
              to: { entityId: toEntityId },
              relationship: { relation: RelationKind.Knows, label: null, validFrom: NOW, validTo: null, confidence: 0.8, evidence: 'met' },
              originModel: 'test-model',
              sourceId: WORK_SOURCE.id,
              domain: WORK_SOURCE.domain,
              sensitivity: WORK_SOURCE.sensitivity,
              boxId,
            },
          ],
        }),
      ],
    });

    expect(await database.first({ sql: 'SELECT status FROM enrichment_queue WHERE source_id = ?', params: [WORK_SOURCE.id] })).toEqual({
      status: 'done',
    });
    expect(
      await database.first({
        sql: 'SELECT COUNT(*) AS total FROM facts WHERE subject_entity_id = ? AND status = ?',
        params: [fromEntityId, FactStatus.Proposed],
      }),
    ).toEqual({ total: 1 });
    expect(await database.first({ sql: 'SELECT COUNT(*) AS total FROM edges WHERE from_entity_id = ?', params: [fromEntityId] })).toEqual({
      total: 1,
    });
  });
});
