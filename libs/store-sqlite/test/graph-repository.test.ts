import {
  AgentRole,
  CommitmentStatus,
  EntityKind,
  EvidenceKind,
  FactStatus,
  RelationKind,
  Tool,
  AuditedTable,
  targetOfEntity,
  type AuditEntry,
  JOB_INITIAL_ATTEMPTS,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { sqlAuditLog, sqlEdgeJobRepository, sqlGraphRepository, sqlUnitOfWork } from '../src';
import { WORK_SOURCE, boxIdOf, NOW, seedEntity, seedFact, seedSources } from './graph-fixture';
import { NodeSqliteDatabase } from './node-sqlite-database';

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
  it('forgets a source with its edge jobs in one unit, jobs first so the source row can go', async () => {
    const database = new NodeSqliteDatabase();
    await seedSources({ database, sources: [WORK_SOURCE] });
    await sqlEdgeJobRepository({ database }).enqueueAll({
      jobs: [
        {
          sourceId: WORK_SOURCE.id,
          contentSha256: 'hash',
          promptVersion: 'v1',
          model: 'test-model',
          attempts: JOB_INITIAL_ATTEMPTS,
          at: NOW,
        },
      ],
    });

    await sqlUnitOfWork({ database }).commit({
      operations: [
        sqlEdgeJobRepository({ database }).deleteForSourceOperation({ sourceId: WORK_SOURCE.id }),
        sqlGraphRepository().forgetSourceOperation({ sourceId: WORK_SOURCE.id }),
      ],
    });

    expect(await database.first({ sql: 'SELECT id FROM edge_jobs WHERE source_id = ?', params: [WORK_SOURCE.id] })).toBeNull();
    expect(await database.first({ sql: 'SELECT id FROM sources WHERE id = ?', params: [WORK_SOURCE.id] })).toBeNull();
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
    const factRow = await database.first<{ id: number }>({
      sql: 'SELECT id FROM facts_unified WHERE subject_entity_id = ?',
      params: [entityId],
    });
    if (factRow === null) throw new Error('Fact not seeded');
    const factId = factRow.id;

    await sqlUnitOfWork({ database }).commit({
      operations: [
        sqlGraphRepository().reviewFactOperation({ factId, status: FactStatus.Accepted }),
        sqlAuditLog({ database }).auditOperation({ entry: auditEntryOf({ factId, action: Tool.ReviewFact, detail: FactStatus.Accepted }) }),
      ],
    });

    expect(await database.first({ sql: 'SELECT status FROM facts_unified WHERE id = ?', params: [factId] })).toEqual({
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
        sql: 'SELECT COUNT(*) AS total FROM facts_unified WHERE subject_entity_id = ? AND status = ?',
        params: [fromEntityId, FactStatus.Proposed],
      }),
    ).toEqual({ total: 1 });
    expect(
      await database.first({ sql: 'SELECT COUNT(*) AS total FROM edges_unified WHERE from_entity_id = ?', params: [fromEntityId] }),
    ).toEqual({
      total: 1,
    });
  });
  it('writes proposed facts and an edge as operations in one unit', async () => {
    const database = new NodeSqliteDatabase();
    await seedSources({ database, sources: [WORK_SOURCE] });
    const fromEntityId = await seedEntity({ database, name: 'Rafael', aliases: [], source: WORK_SOURCE });
    const toEntityId = await seedEntity({ database, name: 'Carla', aliases: [], source: WORK_SOURCE });
    const boxId = boxIdOf({ source: WORK_SOURCE });
    const entity = { entityId: fromEntityId, name: 'Rafael', kind: EntityKind.Person, boxId };
    const repository = sqlGraphRepository();

    await sqlUnitOfWork({ database }).commit({
      operations: [
        repository.proposedFactsOperation({
          facts: [{ predicate: 'works_at', object: 'Acme', validFrom: NOW, confidence: 0.9 }],
          entities: [targetOfEntity({ entity })],
          model: 'test-model',
          sourceId: WORK_SOURCE.id,
          domain: WORK_SOURCE.domain,
          sensitivity: WORK_SOURCE.sensitivity,
          boxId,
        }),
        repository.insertEdgeOperation({
          from: { entityId: fromEntityId },
          to: { entityId: toEntityId },
          relationship: { relation: RelationKind.Knows, label: null, validFrom: NOW, validTo: null, confidence: 0.8, evidence: 'met' },
          originModel: 'test-model',
          sourceId: WORK_SOURCE.id,
          domain: WORK_SOURCE.domain,
          sensitivity: WORK_SOURCE.sensitivity,
          boxId,
        }),
      ],
    });

    expect(
      await database.first({
        sql: 'SELECT COUNT(*) AS total FROM facts_unified WHERE subject_entity_id = ? AND status = ?',
        params: [fromEntityId, FactStatus.Proposed],
      }),
    ).toEqual({ total: 1 });
    expect(
      await database.first({ sql: 'SELECT COUNT(*) AS total FROM edges_unified WHERE from_entity_id = ?', params: [fromEntityId] }),
    ).toEqual({
      total: 1,
    });
  });

  it('writes the informed date and the open commitment of a source as operations', async () => {
    const database = new NodeSqliteDatabase();
    await seedSources({ database, sources: [WORK_SOURCE] });
    const ownerEntityId = await seedEntity({ database, name: 'Rafael', aliases: [], source: WORK_SOURCE });
    const boxId = boxIdOf({ source: WORK_SOURCE });

    await sqlUnitOfWork({ database }).commit({
      operations: [
        sqlGraphRepository().informedDateOperation({
          sourceId: WORK_SOURCE.id,
          date: { iso: '2026-12-30', what: 'entrega' },
          domain: WORK_SOURCE.domain,
          sensitivity: WORK_SOURCE.sensitivity,
          boxId,
        }),
        sqlGraphRepository().informedCommitmentOperation({
          sourceId: WORK_SOURCE.id,
          owner: { entityId: ownerEntityId },
          commitment: { what: 'enviar relatório', due: '2026-12-30' },
          domain: WORK_SOURCE.domain,
          sensitivity: WORK_SOURCE.sensitivity,
          boxId,
        }),
      ],
    });

    expect(
      await database.first({
        sql: 'SELECT COUNT(*) AS total FROM evidence_unified WHERE source_id = ? AND kind = ? AND quote = ?',
        params: [WORK_SOURCE.id, EvidenceKind.Date, 'entrega'],
      }),
    ).toEqual({ total: 1 });
    expect(
      await database.first({
        sql: 'SELECT description, status FROM commitments_unified WHERE source_id = ?',
        params: [WORK_SOURCE.id],
      }),
    ).toEqual({ description: 'enviar relatório', status: CommitmentStatus.Open });
  });

  it('marks the queue item of a source done as an operation', async () => {
    const database = new NodeSqliteDatabase();
    await seedSources({ database, sources: [WORK_SOURCE] });

    await sqlUnitOfWork({ database }).commit({
      operations: [sqlGraphRepository().completeQueueOperation({ sourceId: WORK_SOURCE.id })],
    });

    expect(await database.first({ sql: 'SELECT status FROM enrichment_queue WHERE source_id = ?', params: [WORK_SOURCE.id] })).toEqual({
      status: 'done',
    });
  });
});
