import { describe, expect, it } from 'vitest';
import { AgentRole, boxScopeOf, unverifiedSourceEligibilityOf } from '@akasha/core';
import { SCHEMA_MIGRATIONS } from '../src/schema-migrations';
import { VERIFICATION_SCHEMA_SQL } from '../src/verification-schema';
import { MEDIA_JOBS_SCHEMA_SQL } from '../src/media-jobs-schema';
import { MEDIA_HELD_SCHEMA_SQL } from '../src/media-held-schema';
import { MEDIA_PREPARATION_SCHEMA_SQL } from '../src/media-preparation-schema';
import { SOURCE_CHUNK_SCHEMA_SQL } from '../src/source-chunk-schema';
import { SOURCES_INDEX_SCHEMA_SQL } from '../src/sources-index-schema';
import { forgetSourceStatements } from '../src/graph-statements';
import { sqlVerificationRepository, unverifiedSourcesStatement } from '../src/verification-repository';
import { sourceVerificationRequestedStatement, sourceVerifiedStatement } from '../src/verification-statements';
import { sqlUnitOfWork } from '../src/unit-of-work';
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
      unverifiedSourcesStatement({
        boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner }) }),
        boxSlug: null,
        sourceIds: [],
        afterSourceId,
        includeUnrecorded: true,
        sourceEligibility: unverifiedSourceEligibilityOf(),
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
            boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner }) }),
            boxSlug: null,
            sourceIds: [],
            afterSourceId: null,
            includeUnrecorded,
            sourceEligibility: unverifiedSourceEligibilityOf(),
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

  it('requestedOperation then verifiedOperation mark a source as requested then verified', async () => {
    const database = await seeded();
    const repository = sqlVerificationRepository({ database });
    const unitOfWork = sqlUnitOfWork({ database });
    await unitOfWork.commit({ operations: [repository.requestedOperation({ sourceId: WORK_SOURCE.id, at: NOW })] });
    expect(await unverifiedIds({ database })).toEqual([HEALTH_SOURCE.id, WORK_SOURCE.id].sort());
    await unitOfWork.commit({ operations: [repository.verifiedOperation({ sourceId: WORK_SOURCE.id, at: NOW })] });
    expect(await unverifiedIds({ database })).toEqual([HEALTH_SOURCE.id]);
  });

  it('verifyOperation stores divergences, the injection flag and the verified mark in one commit', async () => {
    const database = await seeded();
    const repository = sqlVerificationRepository({ database });
    await sqlUnitOfWork({ database }).commit({
      operations: [
        repository.verifyOperation({
          sourceId: WORK_SOURCE.id,
          divergences: ['verifier-unavailable'],
          injectionSuspected: true,
          at: NOW,
        }),
      ],
    });
    expect(await unverifiedIds({ database })).toEqual([HEALTH_SOURCE.id]);
    expect(
      await database.all<{ divergences: string; injectionSuspected: number }>({
        sql: 'SELECT divergences, injection_suspected AS injectionSuspected FROM sources WHERE id = ?',
        params: [WORK_SOURCE.id],
      }),
    ).toEqual([{ divergences: '["verifier-unavailable"]', injectionSuspected: 1 }]);
  });

  it('flagOperation records divergences and the injection flag without a verified mark', async () => {
    const database = await seeded();
    await sqlUnitOfWork({ database }).commit({
      operations: [
        sqlVerificationRepository({ database }).flagOperation({
          sourceId: WORK_SOURCE.id,
          divergences: ['higher-sensitivity'],
          injectionSuspected: false,
        }),
      ],
    });
    expect(
      await database.all<{ divergences: string; injectionSuspected: number }>({
        sql: 'SELECT divergences, injection_suspected AS injectionSuspected FROM sources WHERE id = ?',
        params: [WORK_SOURCE.id],
      }),
    ).toEqual([{ divergences: '["higher-sensitivity"]', injectionSuspected: 0 }]);
    expect(await unverifiedIds({ database })).toEqual([HEALTH_SOURCE.id, WORK_SOURCE.id].sort());
  });

  it('forgetting a source drops its verification mark', async () => {
    const database = await seeded();
    await database.run(sourceVerifiedStatement({ sourceId: WORK_SOURCE.id, at: NOW }));
    await database.transaction(forgetSourceStatements({ sourceId: WORK_SOURCE.id }));
    expect(await database.all({ sql: 'SELECT source_id FROM source_verification', params: [] })).toEqual([]);
  });
});
