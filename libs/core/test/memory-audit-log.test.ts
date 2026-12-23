import { describe } from 'vitest';

const MEMORY_BOX_ID = 1;
import { runAuditLogContract } from './contract/audit-log-contract';
import { memoryAuditLog } from '../src/memory-audit-log';
import { memoryUnitOfWork, memoryWriteOperationOf } from '../src/unit-of-work';

describe('memoryAuditLog', () => {
  runAuditLogContract({
    createFixture: async () => {
      const auditLog = memoryAuditLog();
      return {
        auditLog,
        boxId: MEMORY_BOX_ID,
        unitOfWork: memoryUnitOfWork(),
        failingOperation: () =>
          memoryWriteOperationOf({
            apply: () => {
              throw new Error('failing operation');
            },
            revert: () => undefined,
          }),
        storedEntryTargets: async () => auditLog.entries.map(({ target }) => target),
      };
    },
  });
});
