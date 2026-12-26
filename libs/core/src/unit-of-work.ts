import type { WriteOperation, MemoryWriteOperation } from './types/unit-of-work.types';
import type { UnitOfWork } from './unit-of-work-port';

const FOREIGN_OPERATION_MESSAGE = 'The memory unit of work only commits operations it planned';

export function memoryWriteOperationOf({ apply, revert }: MemoryWriteOperation): WriteOperation {
  return { apply, revert };
}

function isMemoryWriteOperation(operation: WriteOperation): operation is MemoryWriteOperation {
  return 'apply' in operation && 'revert' in operation;
}

export function memoryUnitOfWork(): UnitOfWork {
  return {
    commit: async ({ operations }) => {
      const applied: MemoryWriteOperation[] = [];
      try {
        operations.forEach((operation) => {
          if (!isMemoryWriteOperation(operation)) throw new Error(FOREIGN_OPERATION_MESSAGE);
          operation.apply();
          applied.push(operation);
        });
      } catch (error) {
        applied.reverse().forEach((operation) => operation.revert());
        throw error;
      }
    },
  };
}
