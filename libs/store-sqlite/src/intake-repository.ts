import {
  excerptStatements,
  intakeStatements,
  registerMediaStatement,
  staleChunksStatement,
  supersedeSourceStatements,
  type IntakeRepository,
} from '@akasha/core';
import { sqlWriteOperation } from './unit-of-work';

export function sqlIntakeRepository(): IntakeRepository {
  return {
    insertOperation: (insert) => sqlWriteOperation({ statements: intakeStatements(insert) }),
    supersedeOperation: ({ previousSourceId, sourceId }) =>
      sqlWriteOperation({ statements: supersedeSourceStatements({ previousSourceId, sourceId }) }),
    registerMediaOperation: ({ sha256, mime, size, at }) =>
      sqlWriteOperation({ statements: [registerMediaStatement({ sha256, mime, size, at })] }),
    indexExcerptsOperation: (request) => sqlWriteOperation({ statements: excerptStatements(request) }),
    clearChunksOperation: ({ sourceId }) => sqlWriteOperation({ statements: [staleChunksStatement({ sourceId })] }),
  };
}
