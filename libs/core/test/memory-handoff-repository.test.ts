import { describe } from 'vitest';
import { runHandoffRepositoryContract } from './contract/handoff-repository-contract';
import { memoryHandoffRepository } from '../src/memory-handoff-repository';
import { memoryUnitOfWork, memoryWriteOperationOf } from '../src/unit-of-work';

const MEMORY_BOX_ID = 1;
const MEMORY_BOX_SLUG = 'contract';

describe('memoryHandoffRepository', () => {
  runHandoffRepositoryContract({
    createFixture: async () => ({
      repository: memoryHandoffRepository({ boxSlugOf: () => MEMORY_BOX_SLUG }),
      unitOfWork: memoryUnitOfWork(),
      failingOperation: () =>
        memoryWriteOperationOf({
          apply: () => {
            throw new Error('failing operation');
          },
          revert: () => undefined,
        }),
      boxId: MEMORY_BOX_ID,
      boxSlug: MEMORY_BOX_SLUG,
    }),
  });
});
