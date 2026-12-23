import { describe, expect, it } from 'vitest';
import { CandidateReason, EntityKind, MergeOrigin, ReviewState } from '@akasha/core';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';

const NEW_TABLES = ['entity_names', 'entity_redirects', 'entity_merge_candidates', 'merged_edge_archive'];

async function firstBoxOf({ database }: { database: NodeSqliteDatabase }): Promise<{ id: number; domain: string; sensitivity: string }> {
  const box = await database.first<{ id: number; domain: string; sensitivity: string }>({
    sql: 'SELECT id, domain, sensitivity FROM boxes ORDER BY id LIMIT 1',
    params: [],
  });
  if (box === null) throw new Error('No box seeded');
  return box;
}

describe('unified entity tables', () => {
  it.each(NEW_TABLES)('creates %s', async (table) => {
    const database = new NodeSqliteDatabase();
    const row = await database.first<{ name: string }>({
      sql: `SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`,
      params: [table],
    });

    expect(row).not.toBeNull();
  });

  it('stores a name per entity, box and normalized name once', async () => {
    const database = new NodeSqliteDatabase();
    const box = await firstBoxOf({ database });
    const insert = {
      sql: `INSERT INTO entity_names (entity_id, box_id, name, normalized_name, kind, domain, sensitivity, origin_source_id, created_at)
        VALUES (1, ?, 'Ana Souza', 'ana souza', ?, ?, ?, 'source', '2026-12-01')`,
      params: [box.id, EntityKind.Person, box.domain, box.sensitivity],
    };
    await database.run(insert);

    await expect(database.run(insert)).rejects.toThrow();
  });

  it('rejects a merge origin outside the enum', async () => {
    const database = new NodeSqliteDatabase();
    const box = await firstBoxOf({ database });

    await expect(
      database.run({
        sql: `INSERT INTO entity_redirects (from_entity_id, to_entity_id, merge_origin, review_state, migration_run, created_at)
          VALUES (1, 2, 'guessed', ?, 1, '2026-12-01')`,
        params: [ReviewState.NotApplicable],
      }),
    ).rejects.toThrow();
  });

  it('rejects a missing review state', async () => {
    const database = new NodeSqliteDatabase();
    const box = await firstBoxOf({ database });

    await expect(
      database.run({
        sql: `INSERT INTO entity_redirects (from_entity_id, to_entity_id, merge_origin, review_state, migration_run, created_at)
          VALUES (1, 2, ?, NULL, 1, '2026-12-01')`,
        params: [MergeOrigin.IdentityConfirmed],
      }),
    ).rejects.toThrow();
  });

  it('accepts every merge origin and review state of the enums', async () => {
    const database = new NodeSqliteDatabase();
    const box = await firstBoxOf({ database });
    const pairs: [MergeOrigin, ReviewState][] = [
      [MergeOrigin.IdentityConfirmed, ReviewState.NotApplicable],
      [MergeOrigin.ExactFullName, ReviewState.MergedAutomaticallyNotReviewed],
      [MergeOrigin.OwnerApproved, ReviewState.ReviewedByOwner],
    ];

    await Promise.all(
      pairs.map(([origin, state], index) =>
        database.run({
          sql: `INSERT INTO entity_redirects (from_entity_id, to_entity_id, merge_origin, review_state, migration_run, created_at)
            VALUES (?, 100, ?, ?, 1, '2026-12-01')`,
          params: [index + 1, origin, state],
        }),
      ),
    );

    const count = await database.first<{ total: number }>({ sql: 'SELECT COUNT(*) AS total FROM entity_redirects', params: [] });
    expect(count?.total).toBe(pairs.length);
  });

  it('rejects a candidate whose first entity id is not the lower one', async () => {
    const database = new NodeSqliteDatabase();
    const box = await firstBoxOf({ database });

    await expect(
      database.run({
        sql: `INSERT INTO entity_merge_candidates (entity_a_id, box_a_id, entity_b_id, box_b_id, reason, status)
          VALUES (5, ?, 3, ?, ?, 'pending')`,
        params: [box.id, box.id, CandidateReason.AliasOnly],
      }),
    ).rejects.toThrow();
  });

  it('rejects a candidate reason outside the enum', async () => {
    const database = new NodeSqliteDatabase();
    const box = await firstBoxOf({ database });

    await expect(
      database.run({
        sql: `INSERT INTO entity_merge_candidates (entity_a_id, box_a_id, entity_b_id, box_b_id, reason, status)
          VALUES (1, ?, 3, ?, 'guessed', 'pending')`,
        params: [box.id, box.id],
      }),
    ).rejects.toThrow();
  });
});
