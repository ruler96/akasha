import { testEnvironment, runInTestObject } from './test-worker';
import type { SqlDatabase, SqlParameter } from '@akasha/core';
import {
  sqlAuditLog,
  sqlBoxRepository,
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
  sqlSplitRepository,
  sqlNotImportedRepository,
  sqlRestoreRepository,
  sqlSourceMoveRepository,
  sqlVerificationRepository,
} from '@akasha/store-sqlite';
import { createDurableDatabase } from '../../src/adapters/durable-sql-database';
import type { BrainInspectionPort } from '../brain-inspection-port';
import type { BrainSeedingPort } from '../brain-seeding-port';
import type { PreviousShapePort } from '../previous-shape-port';
import { sqlBrainInspectionOf } from './brain-inspection';
import { sqlBrainSeedingOf } from './brain-seeding';
import { storagePreviousShapeOf } from './previous-shape';
import type { AlarmTestPort } from '../alarm-test-port';
import { storageAlarmTestOf } from './alarm-test';
import type { AuditTestPort } from '../audit-test-port';
import { sqlAuditTestOf } from './audit-test';
import type { CrossBoxEdgePort } from '../cross-box-edge-port';
import { sqlCrossBoxEdgeOf } from './cross-box-edge';
import type { EdgeJobTestPort } from '../edge-job-test-port';
import { sqlEdgeJobTestOf } from './edge-job-test';
import type { EntityTestPort } from '../entity-test-port';
import { sqlEntityTestOf } from './entity-test';
import type { HandoffAttachmentInspectionPort } from '../handoff-attachment-inspection-port';
import { sqlHandoffAttachmentInspectionOf } from './handoff-attachment-inspection';
import type { MediaJobInspectionPort } from '../media-job-inspection-port';
import { sqlMediaJobInspectionOf } from './media-job-inspection';
import type { NotImportedTestPort } from '../not-imported-test-port';
import { sqlNotImportedTestOf } from './not-imported-test';
import type { ProposalTestPort } from '../proposal-test-port';
import { sqlProposalTestOf } from './proposal-test';
import type { SourceInspectionPort } from '../source-inspection-port';
import { sqlSourceInspectionOf } from './source-inspection';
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
      alarm: storageAlarmTestOf({ storage: state.storage }),
      audits: sqlAuditTestOf({ database }),
      crossBoxEdges: sqlCrossBoxEdgeOf({ database }),
      edgeJobs: sqlEdgeJobTestOf({ database }),
      entities: sqlEntityTestOf({ database }),
      handoffAttachments: sqlHandoffAttachmentInspectionOf({ database }),
      mediaJobs: sqlMediaJobInspectionOf({ database }),
      notImported: sqlNotImportedTestOf({ database }),
      proposals: sqlProposalTestOf({ database }),
      sources: sqlSourceInspectionOf({ database }),
    };
    return work(database, state.storage, repositories, ports);
  });
}

export type BrainTestPorts = {
  repositories: TestRepositories;
  seeding: BrainSeedingPort;
  inspection: BrainInspectionPort;
  previousShape: PreviousShapePort;
  alarm: AlarmTestPort;
  audits: AuditTestPort;
  crossBoxEdges: CrossBoxEdgePort;
  edgeJobs: EdgeJobTestPort;
  entities: EntityTestPort;
  handoffAttachments: HandoffAttachmentInspectionPort;
  mediaJobs: MediaJobInspectionPort;
  notImported: NotImportedTestPort;
  proposals: ProposalTestPort;
  sources: SourceInspectionPort;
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
