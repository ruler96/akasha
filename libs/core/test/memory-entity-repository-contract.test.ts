import { describe } from 'vitest';
import { runEntityRepositoryContract } from './contract/entity-repository-contract';
import { ARCHIVED_CONTRACT_BOX, contractBoxRecords, OPEN_CONTRACT_BOX, RESTRICTED_CONTRACT_BOX } from './contract/contract-boxes';
import { memoryEntityRepository } from '../src/memory-entity-repository';
import { memoryUnitOfWork, memoryWriteOperationOf } from '../src/unit-of-work';

describe('memoryEntityRepository', () => {
  runEntityRepositoryContract({
    createFixture: async () => ({
      repository: memoryEntityRepository({ boxes: contractBoxRecords() }),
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
