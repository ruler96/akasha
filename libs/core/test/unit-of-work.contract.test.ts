import { describe } from 'vitest';
import { memoryUnitOfWork, memoryWriteOperationOf } from '../src/unit-of-work';
import { runUnitOfWorkContract } from './contract/unit-of-work-contract';

describe('memoryUnitOfWork', () => {
  runUnitOfWorkContract({
    createFixture: async () => {
      const rows = new Set<string>();
      return {
        unitOfWork: memoryUnitOfWork(),
        insertOperation: ({ key }) =>
          memoryWriteOperationOf({
            apply: () => {
              rows.add(key);
            },
            revert: () => {
              rows.delete(key);
            },
          }),
        failingOperation: () =>
          memoryWriteOperationOf({
            apply: () => {
              throw new Error('write refused');
            },
            revert: () => {},
          }),
        storedKeys: async () => [...rows],
      };
    },
  });
});
