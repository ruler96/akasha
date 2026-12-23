import { describe } from 'vitest';
import { runHandoffRepositoryContract } from './contract/handoff-repository-contract';
import { ARCHIVED_CONTRACT_BOX, contractBoxRecords, OPEN_CONTRACT_BOX, RESTRICTED_CONTRACT_BOX } from './contract/contract-boxes';
import { memoryHandoffRepository } from '../src/memory-handoff-repository';
import { memoryUnitOfWork, memoryWriteOperationOf } from '../src/unit-of-work';

describe('memoryHandoffRepository', () => {
  runHandoffRepositoryContract({
    createFixture: async () => ({
      repository: memoryHandoffRepository({ boxes: contractBoxRecords() }),
      unitOfWork: memoryUnitOfWork(),
      failingOperation: () =>
        memoryWriteOperationOf({
          apply: () => {
            throw new Error('failing operation');
          },
          revert: () => undefined,
        }),
      openBox: OPEN_CONTRACT_BOX,
      restrictedBox: RESTRICTED_CONTRACT_BOX,
      archivedBox: ARCHIVED_CONTRACT_BOX,
    }),
  });
});
