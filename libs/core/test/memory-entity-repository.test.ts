import { describe } from 'vitest';
import { runEntityRepositoryContract } from './contract/entity-repository-contract';
import { memoryEntityRepository } from '../src/memory-entity-repository';
import { memoryUnitOfWork, memoryWriteOperationOf } from '../src/unit-of-work';

const MEMORY_BOX_ID = 1;

describe('memoryEntityRepository', () => {
  runEntityRepositoryContract({
    createFixture: async () => ({
      repository: memoryEntityRepository(),
      unitOfWork: memoryUnitOfWork(),
      failingOperation: () =>
        memoryWriteOperationOf({
          apply: () => {
            throw new Error('failing operation');
          },
          revert: () => undefined,
        }),
      boxId: MEMORY_BOX_ID,
    }),
  });
});
