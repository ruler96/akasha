import type { BrainStorage, SqlDatabase } from '@akasha/core';
import { sqlAuditLog } from './audit-log';
import { sqlBoxRepository } from './boxes';
import { sqlBrainInventory } from './brain-inventory';
import { sqlChunkJudgmentRepository, sqlEdgeOriginRepository } from './chunk-judgment-repository';
import { sqlCrossBoxCountRepository } from './cross-box-count-repository';
import { sqlEdgeJobRepository } from './edge-job-repository';
import { sqlEdgeSourceCatalog } from './edge-source-catalog';
import { sqlEmbeddingBackfill } from './sql-embedding-backfill';
import { sqlEntityRepository } from './entity-repository';
import { sqlExportRepository } from './export-repository';
import { sqlGraphReadModel } from './sql-graph-read-model';
import { sqlGraphRepository } from './graph-repository';
import { sqlHandoffAttachmentRepository } from './handoff-attachment-repository';
import { sqlHandoffRepository } from './handoff-repository';
import { sqlHarnessReadModel } from './harness-read-model';
import { sqlImportRepository } from './import-repository';
import { sqlIntakeDuplicates } from './intake-duplicates';
import { sqlIntakeRepository } from './intake-repository';
import { sqlLexicalIndex } from './sql-lexical-index';
import { sqlMediaJobRepository } from './media-job-repository';
import { sqlMediaPreparationRepository } from './media-preparation-repository';
import { sqlNotImportedRepository } from './not-imported-repository';
import { sqlRestoreRepository } from './restore-repository';
import { sqlRoleReadModel } from './role-read-model';
import { sqlSourceMoveRepository } from './source-move-repository';
import { sqlSpendLedger } from './spend-ledger';
import { sqlSplitRepository } from './split-repository';
import { sqlUnifiedEntityRepository } from './unified-entity-repository';
import { sqlUnitOfWork } from './unit-of-work';
import { sqlVectorIndex } from './sql-vector-index';
import { sqlVerificationRepository } from './verification-repository';

export function sqliteBrainStorageOf({ database }: { database: SqlDatabase }): BrainStorage {
  return {
    auditLog: sqlAuditLog({ database }),
    boxRepository: sqlBoxRepository({ database }),
    brainInventory: sqlBrainInventory({ database }),
    chunkJudgmentRepository: sqlChunkJudgmentRepository({ database }),
    crossBoxCountRepository: sqlCrossBoxCountRepository({ database }),
    edgeJobRepository: sqlEdgeJobRepository({ database }),
    edgeOriginRepository: sqlEdgeOriginRepository(),
    edgeSourceCatalog: sqlEdgeSourceCatalog({ database }),
    entityRepository: sqlEntityRepository({ database }),
    exportRepository: sqlExportRepository({ database }),
    graphReadModel: sqlGraphReadModel({ database }),
    graphRepository: sqlGraphRepository(),
    handoffAttachmentRepository: sqlHandoffAttachmentRepository({ database }),
    handoffRepository: sqlHandoffRepository({ database }),
    harnessReadModel: sqlHarnessReadModel({ database }),
    importRepository: sqlImportRepository({ database }),
    intakeDuplicates: sqlIntakeDuplicates({ database }),
    intakeRepository: sqlIntakeRepository({ database }),
    lexicalIndex: sqlLexicalIndex({ database }),
    mediaJobRepository: sqlMediaJobRepository({ database }),
    mediaPreparationRepository: sqlMediaPreparationRepository({ database }),
    notImportedRepository: sqlNotImportedRepository({ database }),
    restoreRepository: sqlRestoreRepository({ database }),
    roleReadModel: sqlRoleReadModel({ database }),
    sourceMoveRepository: sqlSourceMoveRepository({ database }),
    spendLedger: sqlSpendLedger({ database }),
    splitRepository: sqlSplitRepository({ database }),
    embeddingBackfill: sqlEmbeddingBackfill({ database }),
    unifiedEntityRepository: sqlUnifiedEntityRepository({ database }),
    unitOfWork: sqlUnitOfWork({ database }),
    vectorIndex: sqlVectorIndex({ database }),
    verificationRepository: sqlVerificationRepository({ database }),
  };
}
