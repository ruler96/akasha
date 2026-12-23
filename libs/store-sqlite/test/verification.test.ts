import { describe, expect, it } from 'vitest';
import {
  AgentRole,
  forgetSourceStatements,
  SCHEMA_MIGRATIONS,
  sourceVerificationRequestedStatement,
  sourceVerifiedStatement,
  VERIFICATION_SCHEMA_SQL,
  MEDIA_JOBS_SCHEMA_SQL,
  MEDIA_HELD_SCHEMA_SQL,
  MEDIA_PREPARATION_SCHEMA_SQL,
  SOURCE_CHUNK_SCHEMA_SQL,
  SOURCES_INDEX_SCHEMA_SQL,
} from '@akasha/core';
import { unverifiedSourcesStatement } from '../src/verification-repository';
import { NOW, scopeOf, sourceStatements, WORK_SOURCE, HEALTH_SOURCE } from '../../core/test/graph-fixture';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';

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
      unverifiedSourcesStatement({
        scope: scopeOf({ role: AgentRole.Owner }),
        boxSlug: null,
        sourceIds: [],
        afterSourceId,
        includeUnrecorded: true,
        limit: LIMIT,
      }),
    )
    .then((rows) => rows.map((row) => row.sourceId));
}

describe('source verification', () => {
  it('is an appended migration', () => {
    expect(SCHEMA_MIGRATIONS[6]).toBe(VERIFICATION_SCHEMA_SQL);
    expect(SCHEMA_MIGRATIONS[7]).toBe(MEDIA_JOBS_SCHEMA_SQL);
    expect(SCHEMA_MIGRATIONS[8]).toBe(MEDIA_PREPARATION_SCHEMA_SQL);
    expect(SCHEMA_MIGRATIONS[9]).toBe(MEDIA_HELD_SCHEMA_SQL);
    expect(SCHEMA_MIGRATIONS[10]).toBe(SOURCE_CHUNK_SCHEMA_SQL);
    expect(SCHEMA_MIGRATIONS[11]).toBe(SOURCES_INDEX_SCHEMA_SQL);
  });

  it('lists unverified sources in id order after the cursor and drops a verified one', async () => {
    const database = await seeded();
    expect(await unverifiedIds({ database })).toEqual([HEALTH_SOURCE.id, WORK_SOURCE.id].sort());
    await database.run(sourceVerifiedStatement({ sourceId: WORK_SOURCE.id, at: NOW }));
    expect(await unverifiedIds({ database })).toEqual([HEALTH_SOURCE.id]);
    expect(await unverifiedIds({ database, afterSourceId: HEALTH_SOURCE.id })).toEqual([]);
  });

  it('lists only requested sources unless unrecorded ones are included', async () => {
    const database = await seeded();
    const requested = (includeUnrecorded: boolean) =>
      database
        .all<{ sourceId: string }>(
          unverifiedSourcesStatement({
            scope: scopeOf({ role: AgentRole.Owner }),
            boxSlug: null,
            sourceIds: [],
            afterSourceId: null,
            includeUnrecorded,
            limit: LIMIT,
          }),
        )
        .then((rows) => rows.map((row) => row.sourceId));
    expect(await requested(false)).toEqual([]);
    await database.run(sourceVerificationRequestedStatement({ sourceId: WORK_SOURCE.id, at: NOW }));
    expect(await requested(false)).toEqual([WORK_SOURCE.id]);
    await database.run(sourceVerifiedStatement({ sourceId: WORK_SOURCE.id, at: NOW }));
    expect(await requested(false)).toEqual([]);
    expect(await requested(true)).toEqual([HEALTH_SOURCE.id]);
  });

  it('forgetting a source drops its verification mark', async () => {
    const database = await seeded();
    await database.run(sourceVerifiedStatement({ sourceId: WORK_SOURCE.id, at: NOW }));
    await database.transaction(forgetSourceStatements({ sourceId: WORK_SOURCE.id }));
    expect(await database.all({ sql: 'SELECT source_id FROM source_verification', params: [] })).toEqual([]);
  });
});
