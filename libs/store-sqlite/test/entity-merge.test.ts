import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EvidenceKind, FactStatus, MergeOrigin, RelationKind, ReviewOrigin, ReviewState, type SqlDatabase } from '@akasha/core';
import { sqlUnifiedEntityRepository, sqlUnitOfWork } from '../src';
import { boxIdOf, LEGAL_SOURCE, seedCommitment, seedEntity, seedFact, seedSources, WORK_SOURCE } from './graph-fixture';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';
import { expectNoOriginAcrossBoxes } from './edge-box-invariant';

const AT = '2026-12-22T00:00:00.000Z';
const SNAPSHOT_TABLES = [
  'entities_unified',
  'entity_names',
  'entity_aliases_unified',
  'facts_unified',
  'commitments_unified',
  'evidence_unified',
  'edges_unified',
  'edge_origins_unified',
  'merged_edge_archive',
  'entity_redirects',
  'entity_merge_moves',
];

let database: NodeSqliteDatabase;

async function snapshotOf(): Promise<Record<string, string[]>> {
  const entries = await Promise.all(
    SNAPSHOT_TABLES.map(async (table) => {
      const rows = await database.all<Record<string, unknown>>({ sql: `SELECT * FROM ${table}`, params: [] });
      return [table, rows.map((row) => JSON.stringify(row)).sort()] as const;
    }),
  );
  return Object.fromEntries(entries);
}

async function rowCount({ sql }: { sql: string }): Promise<number> {
  const row = await database.first<{ total: number }>({ sql, params: [] });
  if (row === null) throw new Error('no count');
  return row.total;
}

async function seedGraph(): Promise<{ survivorId: number; mergedId: number; otherId: number; earlierId: number }> {
  await seedSources({ database, sources: [WORK_SOURCE] });
  const survivorId = await seedEntity({ database, name: 'Maria Souza', aliases: ['Maria'], source: WORK_SOURCE });
  const mergedId = await seedEntity({ database, name: 'Maria Lima', aliases: ['Maria', 'Mari'], source: WORK_SOURCE });
  const otherId = await seedEntity({ database, name: 'Carla Dias', aliases: [], source: WORK_SOURCE });
  await seedFact({ database, entityId: mergedId, predicate: 'works_at', object: 'Acme', validFrom: '2025-01-01', source: WORK_SOURCE });
  await seedCommitment({ database, ownerId: mergedId, description: 'Send the proposal', dueDate: '2025-02-01', source: WORK_SOURCE });
  await database.run({
    sql: `INSERT INTO evidence_unified (source_id, kind, quote, span_start, span_end, entity_id, iso_date, domain, sensitivity, box_id)
      VALUES (?, ?, 'Maria Lima', NULL, NULL, ?, NULL, ?, ?, ?)`,
    params: [WORK_SOURCE.id, EvidenceKind.Mention, mergedId, WORK_SOURCE.domain, WORK_SOURCE.sensitivity, boxIdOf({ source: WORK_SOURCE })],
  });
  await addEdge({ database, fromId: mergedId, toId: otherId });
  await addEdge({ database, fromId: survivorId, toId: mergedId });
  await database.run({
    sql: `INSERT INTO edge_origins_unified (edge_id, source_id, window_index, window_sha256)
      SELECT id, source_id, 0, 'sha-window' FROM edges_unified WHERE from_entity_id = ? AND to_entity_id = ?`,
    params: [survivorId, mergedId],
  });
  const earlierId = await seedEntity({ database, name: 'Mari Antiga', aliases: [], source: WORK_SOURCE });
  await database.run({
    sql: 'INSERT INTO entity_redirects (from_entity_id, to_entity_id, merge_origin, review_state, migration_run, created_at) VALUES (?, ?, ?, ?, 0, ?)',
    params: [earlierId, mergedId, MergeOrigin.OwnerApproved, ReviewState.ReviewedByOwner, AT],
  });
  return { survivorId, mergedId, otherId, earlierId };
}

async function addEdge({ database: db, fromId, toId }: { database: SqlDatabase; fromId: number; toId: number }): Promise<void> {
  await db.run({
    sql: `INSERT INTO edges_unified (from_entity_id, to_entity_id, relation, label, valid_from, valid_to, confidence, origin_model, status, evidence, source_id, domain, sensitivity, box_id, review_origin)
      VALUES (?, ?, ?, NULL, '2025-01-01', NULL, 1, 'test', ?, 'quote', ?, ?, ?, ?, ?)`,
    params: [
      fromId,
      toId,
      RelationKind.Knows,
      FactStatus.Accepted,
      WORK_SOURCE.id,
      WORK_SOURCE.domain,
      WORK_SOURCE.sensitivity,
      boxIdOf({ source: WORK_SOURCE }),
      ReviewOrigin.Owner,
    ],
  });
}

afterEach(async () => {
  await expectNoOriginAcrossBoxes({ database });
});

beforeEach(async () => {
  database = new NodeSqliteDatabase();
});

describe('merging entities through the ledger', () => {
  it('moves what the merged entity had to the survivor and records a redirect', async () => {
    const { survivorId, mergedId, otherId } = await seedGraph();
    const repository = sqlUnifiedEntityRepository({ database });
    await sqlUnitOfWork({ database }).commit({
      operations: [
        repository.mergeOperation({
          survivorEntityId: survivorId,
          mergedEntityId: mergedId,
          mergeOrigin: MergeOrigin.OwnerApproved,
          reviewState: ReviewState.ReviewedByOwner,
          at: AT,
        }),
      ],
    });

    expect(await rowCount({ sql: `SELECT COUNT(*) AS total FROM entities_unified WHERE id = ${mergedId}` })).toBe(0);
    expect(await rowCount({ sql: `SELECT COUNT(*) AS total FROM facts_unified WHERE subject_entity_id = ${survivorId}` })).toBe(1);
    expect(await rowCount({ sql: `SELECT COUNT(*) AS total FROM commitments_unified WHERE owner_entity_id = ${survivorId}` })).toBe(1);
    expect(await rowCount({ sql: `SELECT COUNT(*) AS total FROM evidence_unified WHERE entity_id = ${survivorId}` })).toBe(1);
    expect(await rowCount({ sql: `SELECT COUNT(*) AS total FROM entity_names WHERE entity_id = ${survivorId}` })).toBe(1);
    expect(
      await rowCount({
        sql: `SELECT COUNT(*) AS total FROM entity_aliases_unified WHERE entity_id = ${survivorId} AND alias = 'Maria Lima'`,
      }),
    ).toBe(1);
    expect(
      await rowCount({
        sql: `SELECT COUNT(*) AS total FROM edges_unified WHERE from_entity_id = ${survivorId} AND to_entity_id = ${otherId}`,
      }),
    ).toBe(1);
    expect(await rowCount({ sql: `SELECT COUNT(*) AS total FROM merged_edge_archive WHERE merge_id = ${mergedId}` })).toBe(1);
    expect(
      await database.first({ sql: 'SELECT to_entity_id AS toId, merge_origin AS mergeOrigin FROM entity_redirects', params: [] }),
    ).toEqual({
      toId: survivorId,
      mergeOrigin: MergeOrigin.OwnerApproved,
    });
  });

  it('never gives the id of a merged entity to an entity created after the merge', async () => {
    const { survivorId, mergedId } = await seedGraph();
    await sqlUnitOfWork({ database }).commit({
      operations: [
        sqlUnifiedEntityRepository({ database }).mergeOperation({
          survivorEntityId: survivorId,
          mergedEntityId: mergedId,
          mergeOrigin: MergeOrigin.OwnerApproved,
          reviewState: ReviewState.ReviewedByOwner,
          at: AT,
        }),
      ],
    });
    const createdId = await seedEntity({ database, name: 'Carla Nunes', aliases: [], source: WORK_SOURCE });
    expect(createdId).toBeGreaterThan(mergedId);
    expect(await rowCount({ sql: `SELECT COUNT(*) AS total FROM entity_id_reservations WHERE entity_id = ${createdId}` })).toBe(0);
  });

  it('repoints the redirects of the merged entity to the survivor and gives them back on unmerge', async () => {
    const { survivorId, mergedId, earlierId } = await seedGraph();
    const repository = sqlUnifiedEntityRepository({ database });
    await sqlUnitOfWork({ database }).commit({
      operations: [
        repository.mergeOperation({
          survivorEntityId: survivorId,
          mergedEntityId: mergedId,
          mergeOrigin: MergeOrigin.OwnerApproved,
          reviewState: ReviewState.ReviewedByOwner,
          at: AT,
        }),
      ],
    });
    expect(
      await rowCount({
        sql: `SELECT COUNT(*) AS total FROM entity_redirects WHERE from_entity_id = ${earlierId} AND to_entity_id = ${survivorId}`,
      }),
    ).toBe(1);

    await sqlUnitOfWork({ database }).commit({ operations: [repository.unmergeOperation({ mergedEntityId: mergedId })] });
    expect(
      await rowCount({
        sql: `SELECT COUNT(*) AS total FROM entity_redirects WHERE from_entity_id = ${earlierId} AND to_entity_id = ${mergedId}`,
      }),
    ).toBe(1);
  });

  it('gives back the origins of an edge the merge removed as a self loop', async () => {
    const { survivorId, mergedId } = await seedGraph();
    const originsBefore = await rowCount({ sql: 'SELECT COUNT(*) AS total FROM edge_origins_unified' });
    const repository = sqlUnifiedEntityRepository({ database });
    await sqlUnitOfWork({ database }).commit({
      operations: [
        repository.mergeOperation({
          survivorEntityId: survivorId,
          mergedEntityId: mergedId,
          mergeOrigin: MergeOrigin.OwnerApproved,
          reviewState: ReviewState.ReviewedByOwner,
          at: AT,
        }),
      ],
    });
    expect(await rowCount({ sql: 'SELECT COUNT(*) AS total FROM edge_origins_unified' })).toBe(originsBefore - 1);

    await sqlUnitOfWork({ database }).commit({ operations: [repository.unmergeOperation({ mergedEntityId: mergedId })] });
    expect(await rowCount({ sql: 'SELECT COUNT(*) AS total FROM edge_origins_unified' })).toBe(originsBefore);
  });

  it('refuses to undo an older merge while a later merge holds one of its rows, and undoes in last in first out order', async () => {
    const { survivorId, mergedId, otherId } = await seedGraph();
    const repository = sqlUnifiedEntityRepository({ database });
    const before = await snapshotOf();
    await sqlUnitOfWork({ database }).commit({
      operations: [
        repository.mergeOperation({
          survivorEntityId: survivorId,
          mergedEntityId: mergedId,
          mergeOrigin: MergeOrigin.OwnerApproved,
          reviewState: ReviewState.ReviewedByOwner,
          at: AT,
        }),
      ],
    });
    await sqlUnitOfWork({ database }).commit({
      operations: [
        repository.mergeOperation({
          survivorEntityId: otherId,
          mergedEntityId: survivorId,
          mergeOrigin: MergeOrigin.OwnerApproved,
          reviewState: ReviewState.ReviewedByOwner,
          at: AT,
        }),
      ],
    });

    await expect(
      sqlUnitOfWork({ database }).commit({ operations: [repository.unmergeOperation({ mergedEntityId: mergedId })] }),
    ).rejects.toThrow('undo that merge first');
    await sqlUnitOfWork({ database }).commit({ operations: [repository.unmergeOperation({ mergedEntityId: survivorId })] });
    await sqlUnitOfWork({ database }).commit({ operations: [repository.unmergeOperation({ mergedEntityId: mergedId })] });
    expect(await snapshotOf()).toEqual(before);
  });

  it('refuses to undo a merge whose repointed name a later merge removed as a duplicate', async () => {
    await seedSources({ database, sources: [WORK_SOURCE, LEGAL_SOURCE] });
    const survivorId = await seedEntity({ database, name: 'Maria Souza', aliases: [], source: LEGAL_SOURCE });
    const mergedId = await seedEntity({ database, name: 'Maria Lima', aliases: [], source: WORK_SOURCE });
    const repository = sqlUnifiedEntityRepository({ database });
    await sqlUnitOfWork({ database }).commit({
      operations: [
        repository.mergeOperation({
          survivorEntityId: survivorId,
          mergedEntityId: mergedId,
          mergeOrigin: MergeOrigin.OwnerApproved,
          reviewState: ReviewState.ReviewedByOwner,
          at: AT,
        }),
      ],
    });
    const duplicateId = await seedEntity({ database, name: 'Maria Lima', aliases: [], source: WORK_SOURCE });
    await sqlUnitOfWork({ database }).commit({
      operations: [
        repository.mergeOperation({
          survivorEntityId: duplicateId,
          mergedEntityId: survivorId,
          mergeOrigin: MergeOrigin.OwnerApproved,
          reviewState: ReviewState.ReviewedByOwner,
          at: AT,
        }),
      ],
    });

    await expect(
      sqlUnitOfWork({ database }).commit({ operations: [repository.unmergeOperation({ mergedEntityId: mergedId })] }),
    ).rejects.toThrow('undo that merge first');
  });

  it('unmerging after a merge gives back exactly the rows it had', async () => {
    const { survivorId, mergedId } = await seedGraph();
    const before = await snapshotOf();
    const repository = sqlUnifiedEntityRepository({ database });
    await sqlUnitOfWork({ database }).commit({
      operations: [
        repository.mergeOperation({
          survivorEntityId: survivorId,
          mergedEntityId: mergedId,
          mergeOrigin: MergeOrigin.OwnerApproved,
          reviewState: ReviewState.ReviewedByOwner,
          at: AT,
        }),
      ],
    });
    await sqlUnitOfWork({ database }).commit({ operations: [repository.unmergeOperation({ mergedEntityId: mergedId })] });

    expect(await snapshotOf()).toEqual(before);
  });
});
