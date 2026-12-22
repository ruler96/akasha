import { env, runInDurableObject } from 'cloudflare:test';
import type { SqlDatabase, SqlParameter } from '@akasha/core';
import {
  sqlExportRepository,
  sqlImportRepository,
  sqlMediaJobRepository,
  sqlMediaPreparationRepository,
  sqlSplitRepository,
  sqlNotImportedRepository,
  sqlRestoreRepository,
  sqlSourceMoveRepository,
  sqlIntakeRepository,
  sqlVerificationRepository,
} from '@akasha/store-sqlite';
import { createDurableDatabase } from '../src/durable-sql-database';
import type { TestOwner } from './owners';

type Row = Record<string, unknown>;

function brainOf({ owner }: { owner: TestOwner }) {
  return env.BRAIN.get(env.BRAIN.idFromName(owner.ownerId));
}

function repositoriesOf({ database }: { database: SqlDatabase }) {
  return {
    notImportedRepository: sqlNotImportedRepository({ database }),
    importRepository: sqlImportRepository({ database }),
    verificationRepository: sqlVerificationRepository({ database }),
    intakeRepository: sqlIntakeRepository({ database }),
    sourceMoveRepository: sqlSourceMoveRepository({ database }),
    mediaJobRepository: sqlMediaJobRepository({ database }),
    mediaPreparationRepository: sqlMediaPreparationRepository({ database }),
    splitRepository: sqlSplitRepository({ database }),
    exportRepository: sqlExportRepository({ database }),
    restoreRepository: sqlRestoreRepository({ database }),
  };
}

export type TestRepositories = ReturnType<typeof repositoriesOf>;

export function withBrain<Result>({
  owner,
  work,
}: {
  owner: TestOwner;
  work: (database: SqlDatabase, storage: DurableObjectStorage, repositories: TestRepositories) => Promise<Result>;
}): Promise<Result> {
  return runInDurableObject(brainOf({ owner }), (_instance, state) => {
    const database = createDurableDatabase({ storage: state.storage });
    return work(database, state.storage, repositoriesOf({ database }));
  });
}

export function queryBrain({ owner, sql, params }: { owner: TestOwner; sql: string; params: SqlParameter[] }): Promise<Row[]> {
  return withBrain({ owner, work: (database) => database.all<Row>({ sql, params }) });
}
