import { describe, expect, it } from 'vitest';
import {
  AgentRole,
  forgetSourceStatements,
  SCHEMA_MIGRATIONS,
  sourceVerifiedStatement,
  unverifiedSourcesStatement,
  VERIFICATION_SCHEMA_SQL,
} from '../src';
import { NOW, scopeOf, sourceStatements, WORK_SOURCE, HEALTH_SOURCE } from './graph-fixture';
import { NodeSqliteDatabase } from './node-sqlite-database';

const LIMIT = 10;

async function seeded(): Promise<NodeSqliteDatabase> {
  const database = new NodeSqliteDatabase();
  await database.transaction([...sourceStatements({ source: WORK_SOURCE }), ...sourceStatements({ source: HEALTH_SOURCE })]);
  return database;
}

function unverifiedIds({
  database,
  afterSourceId = null,
}: {
  database: NodeSqliteDatabase;
  afterSourceId?: string | null;
}): Promise<string[]> {
  return database
    .all<{ sourceId: string }>(
      unverifiedSourcesStatement({ scope: scopeOf({ role: AgentRole.Owner }), boxSlug: null, sourceIds: [], afterSourceId, limit: LIMIT }),
    )
    .then((rows) => rows.map((row) => row.sourceId));
}

describe('source verification', () => {
  it('is an appended migration', () => {
    expect(SCHEMA_MIGRATIONS.at(-1)).toBe(VERIFICATION_SCHEMA_SQL);
  });

  it('lists unverified sources in id order after the cursor and drops a verified one', async () => {
    const database = await seeded();
    expect(await unverifiedIds({ database })).toEqual([HEALTH_SOURCE.id, WORK_SOURCE.id].sort());
    await database.run(sourceVerifiedStatement({ sourceId: WORK_SOURCE.id, at: NOW }));
    expect(await unverifiedIds({ database })).toEqual([HEALTH_SOURCE.id]);
    expect(await unverifiedIds({ database, afterSourceId: HEALTH_SOURCE.id })).toEqual([]);
  });

  it('forgetting a source drops its verification mark', async () => {
    const database = await seeded();
    await database.run(sourceVerifiedStatement({ sourceId: WORK_SOURCE.id, at: NOW }));
    await database.transaction(forgetSourceStatements({ sourceId: WORK_SOURCE.id }));
    expect(await database.all({ sql: 'SELECT source_id FROM source_verification', params: [] })).toEqual([]);
  });
});
