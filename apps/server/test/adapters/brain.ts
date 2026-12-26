import { testEnvironment, runInTestObject } from './test-worker';
import type { OwnerIgnoredChunkKinds, SqlDatabase, SqlParameter } from '@akasha/core';
import {
  sqlAuditLog,
  sqlBoxRepository,
  sqlChunkJudgmentRepository,
  sqlEdgeOriginRepository,
  sqlEmbeddingBackfill,
  sqlGraphReadModel,
  sqlHandoffAttachmentRepository,
  sqlHandoffRepository,
  sqlHarnessReadModel,
  sqlIntakeDuplicates,
  sqlLexicalIndex,
  sqlRoleReadModel,
  sqlUnitOfWork,
  sqlVectorIndex,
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
  sqlSpendLedger,
  sqlSplitRepository,
  sqlNotImportedRepository,
  sqlRestoreRepository,
  sqlSourceMoveRepository,
  sqlVerificationRepository,
} from '@akasha/store-sqlite';
import { storedJudgmentPolicyMemoryOf } from '../../src/adapters/judgment-policy-memory-adapter';
import { storedOwnerIgnoredChunkKindsOf } from '../../src/adapters/owner-ignored-chunk-kinds-adapter';
import type { JudgmentPolicyMemory } from '../../src/types/chunk-edge-runner.types';
import { createDurableDatabase } from '../../src/adapters/durable-sql-database';
import type { BrainInspectionPort } from '../brain-inspection-port';
import type { BoxInspectionPort } from '../box-inspection-port';
import type { BrainSeedingPort } from '../brain-seeding-port';
import type { IntakeInspectionPort } from '../intake-inspection-port';
import type { MediaInspectionPort } from '../media-inspection-port';
import type { EdgeJobTestPort } from '../edge-job-test-port';
import type { GraphInspectionPort } from '../graph-inspection-port';
import type { SourceInspectionPort } from '../source-inspection-port';
import type { SourceSeedingPort } from '../source-seeding-port';
import type { PreviousShapePort } from '../previous-shape-port';
import type { ReadAuditPort } from '../read-audit-port';
import { sqlBrainInspectionOf } from './brain-inspection';
import { sqlBoxInspectionOf } from './box-inspection';
import { sqlBrainSeedingOf } from './brain-seeding';
import { sqlIntakeInspectionOf } from './intake-inspection';
import { sqlMediaInspectionOf } from './media-inspection';
import { sqlReadAuditOf } from './read-audit';
import { sqlSourceInspectionOf } from './source-inspection';
import { sqlEdgeJobTestOf } from './edge-job-test';
import { sqlGraphInspectionOf } from './graph-inspection';
import { sqlSourceSeedingOf } from './source-seeding';
import { storagePreviousShapeOf } from './previous-shape';
import type { TestOwner } from '../owners';

type Row = Record<string, unknown>;

export function brainOf({ owner }: { owner: TestOwner }) {
  return testEnvironment.BRAIN.get(testEnvironment.BRAIN.idFromName(owner.ownerId));
}

function repositoriesOf({ database }: { database: SqlDatabase }) {
  return {
    boxRepository: sqlBoxRepository({ database }),
    chunkJudgments: sqlChunkJudgmentRepository({ database }),
    spendLedger: sqlSpendLedger({ database }),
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
    intakeDuplicates: sqlIntakeDuplicates({ database }),
    handoffRepository: sqlHandoffRepository({ database }),
    handoffAttachmentRepository: sqlHandoffAttachmentRepository({ database }),
    edgeOriginRepository: sqlEdgeOriginRepository(),
    harnessReadModel: sqlHarnessReadModel({ database }),
    graphReadModel: sqlGraphReadModel({ database }),
    auditLog: sqlAuditLog({ database }),
    unitOfWork: sqlUnitOfWork({ database }),
    roleReadModel: sqlRoleReadModel({ database }),
    lexicalIndex: sqlLexicalIndex({ database }),
    vectorIndex: sqlVectorIndex({ database }),
    embeddingBackfill: sqlEmbeddingBackfill({ database }),
  };
}

export type TestRepositories = ReturnType<typeof repositoriesOf>;

export function withBrain<Result>({
  owner,
  work,
}: {
  owner: TestOwner;
  work: (database: SqlDatabase, storage: DurableObjectStorage, repositories: TestRepositories, ports: BrainTestPorts) => Promise<Result>;
}): Promise<Result> {
  return runInTestObject(brainOf({ owner }), (_instance, state) => {
    const database = createDurableDatabase({
      storage: state.storage,
      exposeCause: () => true,
    });
    const repositories = repositoriesOf({ database });
    const ports = {
      repositories,
      seeding: sqlBrainSeedingOf({ database }),
      inspection: sqlBrainInspectionOf({ database }),
      previousShape: storagePreviousShapeOf({ storage: state.storage }),
      readAudit: sqlReadAuditOf({ database }),
      sourceInspection: sqlSourceInspectionOf({ database }),
      intakeInspection: sqlIntakeInspectionOf({ database }),
      mediaInspection: sqlMediaInspectionOf({ database }),
      graphInspection: sqlGraphInspectionOf({ database }),
      boxInspection: sqlBoxInspectionOf({ database }),
      edgeJobTest: sqlEdgeJobTestOf({ database }),
      sourceSeeding: sqlSourceSeedingOf({ database }),
      storedSettings: {
        ignoredKinds: storedOwnerIgnoredChunkKindsOf({ storage: state.storage }),
        judgmentPolicy: storedJudgmentPolicyMemoryOf({ storage: state.storage }),
      },
    };
    return work(database, state.storage, repositories, ports);
  });
}

export type BrainTestPorts = {
  repositories: TestRepositories;
  seeding: BrainSeedingPort;
  inspection: BrainInspectionPort;
  previousShape: PreviousShapePort;
  readAudit: ReadAuditPort;
  sourceInspection: SourceInspectionPort;
  intakeInspection: IntakeInspectionPort;
  mediaInspection: MediaInspectionPort;
  graphInspection: GraphInspectionPort;
  boxInspection: BoxInspectionPort;
  edgeJobTest: EdgeJobTestPort;
  sourceSeeding: SourceSeedingPort;
  storedSettings: { ignoredKinds: OwnerIgnoredChunkKinds; judgmentPolicy: JudgmentPolicyMemory };
};

export function withBrainPorts<Result>({
  owner,
  work,
}: {
  owner: TestOwner;
  work: (ports: BrainTestPorts) => Promise<Result>;
}): Promise<Result> {
  return withBrain({ owner, work: (_database, _storage, _repositories, ports) => work(ports) });
}

export function queryBrain({ owner, sql, params }: { owner: TestOwner; sql: string; params: SqlParameter[] }): Promise<Row[]> {
  return withBrain({ owner, work: (database) => database.all<Row>({ sql, params }) });
}
