
export type WriteOperation = object;

export type UnitOfWork = {
  commit: ({ operations }: { operations: WriteOperation[] }) => Promise<void>;
};

export type MemoryWriteOperation = { apply: () => void; revert: () => void };
