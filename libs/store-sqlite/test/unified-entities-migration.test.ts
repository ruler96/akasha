import { describe, expect, it } from 'vitest';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';
import { seedTwoBoxPeople } from './unified-entities-fixture';

async function entityRows({ database, name }: { database: NodeSqliteDatabase; name: string }) {
  return database.all<{ id: number; slug: string; kind: string }>({
    sql: `SELECT e.id AS id, b.slug AS slug, e.kind AS kind FROM entities e JOIN boxes b ON b.id = e.box_id
      WHERE lower(e.canonical_name) = lower(?) ORDER BY e.id`,
    params: [name],
  });
}

describe('two-box people fixture', () => {
  it('seeds one exact full name in two boxes as two entities', async () => {
    const database = new NodeSqliteDatabase();
    await seedTwoBoxPeople({ database });

    const rows = await entityRows({ database, name: 'Ana Souza' });

    expect(rows.map((row) => row.slug)).toEqual(['career', 'client-alpha']);
  });

  it('seeds a single-token name in two boxes', async () => {
    const database = new NodeSqliteDatabase();
    await seedTwoBoxPeople({ database });

    expect((await entityRows({ database, name: 'João' })).map((row) => row.slug)).toEqual(['career', 'client-alpha']);
  });

  it('seeds two entities of one normalized name inside one box, and one in the other box', async () => {
    const database = new NodeSqliteDatabase();
    await seedTwoBoxPeople({ database });

    const rows = await entityRows({ database, name: 'Carlos Lima' });

    expect(rows.map((row) => row.slug)).toEqual(['career', 'career', 'client-alpha']);
  });

  it('seeds a company with the same name in two boxes, with its kind set to company', async () => {
    const database = new NodeSqliteDatabase();
    await seedTwoBoxPeople({ database });

    const rows = await entityRows({ database, name: 'Acme Ltda' });

    expect(rows.map((row) => row.kind)).toEqual(['company', 'company']);
  });

  it('seeds an alias in one box that names an entity of the other box', async () => {
    const database = new NodeSqliteDatabase();
    await seedTwoBoxPeople({ database });

    const aliasRows = await database.all<{ slug: string }>({
      sql: `SELECT b.slug AS slug FROM entity_aliases a JOIN boxes b ON b.id = a.box_id JOIN entities e ON e.id = a.entity_id
        WHERE a.normalized_alias = 'bia souza' AND e.canonical_name = 'Beatriz Souza'`,
      params: [],
    });

    expect(aliasRows.map((row) => row.slug)).toEqual(['client-alpha']);
  });

  it('seeds an edge in each box, tagged with that box', async () => {
    const database = new NodeSqliteDatabase();
    await seedTwoBoxPeople({ database });

    const edgeRows = await database.all<{ slug: string }>({
      sql: 'SELECT b.slug AS slug FROM edges e JOIN boxes b ON b.id = e.box_id ORDER BY e.id',
      params: [],
    });

    expect(edgeRows.map((row) => row.slug)).toEqual(['career', 'client-alpha']);
  });
});

describe('unified entities migration', () => {
  it.todo('merges an exact full name across boxes, marked merged automatically and not reviewed');
  it.todo('leaves a single-token name in both boxes and lists it for review');
  it.todo('leaves a company with one name in two boxes and lists it for review');
  it.todo('lists an alias-only match and does not merge it');
  it.todo('does not merge two entities of one normalized name inside one box, and lists the group as ambiguous');
  it.todo('keeps every fact, edge, commitment and evidence row in its box');
  it.todo('running the migration a second time changes nothing');
  it.todo('an identity link merges its two entities with the reason identity confirmed');
  it.todo('unmerge restores the per-box rows, facts, edges and aliases of a merge, against a snapshot taken before the migration');
  it.todo('unmerge restores archived self-loop edges');
  it.todo('unmerge is refused after a later merge touches the person, and changes nothing');
  it.todo('unmerging twice changes nothing the second time');
  it.todo('a new entity after the migration never takes a legacy id');
});
