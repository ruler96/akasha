import { testEnvironment, runInTestObject } from './test-worker';
import type { SqlDatabase, SqlParameter } from '@akasha/core';
import {
  sqlBoxRepository,
  sqlExportRepository,
  sqlImportRepository,
  sqlMediaJobRepository,
  sqlIntakeRepository,
  sqlCrossBoxCountRepository,
  sqlEdgeJobRepository,
  sqlEdgeSourceCatalog,
  sqlEntityRepository,
  sqlUnifiedEntityRepository,
  sqlGraphRepository,
  sqlMediaPreparationRepository,
  sqlSplitRepository,
  sqlNotImportedRepository,
  sqlRestoreRepository,
  sqlSourceMoveRepository,
  sqlVerificationRepository,
} from '@akasha/store-sqlite';
import { createDurableDatabase } from '../../src/adapters/durable-sql-database';
import type { TestOwner } from '../owners';

type Row = Record<string, unknown>;

export function brainOf({ owner }: { owner: TestOwner }) {
  return testEnvironment.BRAIN.get(testEnvironment.BRAIN.idFromName(owner.ownerId));
}

function repositoriesOf({ database }: { database: SqlDatabase }) {
  return {
    boxRepository: sqlBoxRepository({ database }),
    notImportedRepository: sqlNotImportedRepository({ database }),
    importRepository: sqlImportRepository({ database }),
    verificationRepository: sqlVerificationRepository({ database }),
    sourceMoveRepository: sqlSourceMoveRepository({ database }),
    mediaJobRepository: sqlMediaJobRepository({ database }),
    intakeRepository: sqlIntakeRepository({ database }),
    edgeJobs: sqlEdgeJobRepository({ database }),
    crossBoxCountRepository: sqlCrossBoxCountRepository({ database }),
    edgeSources: sqlEdgeSourceCatalog({ database }),
    entityRepository: sqlEntityRepository({ database }),
    unifiedEntityRepository: sqlUnifiedEntityRepository({ database }),
    graphRepository: sqlGraphRepository(),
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
  return runInTestObject(brainOf({ owner }), (_instance, state) => {
    const database = createDurableDatabase({
      storage: state.storage,
      exposeCause: () => true,
    });
    return work(database, state.storage, repositoriesOf({ database }));
  });
}

export function queryBrain({ owner, sql, params }: { owner: TestOwner; sql: string; params: SqlParameter[] }): Promise<Row[]> {
  return withBrain({ owner, work: (database) => database.all<Row>({ sql, params }) });
}
