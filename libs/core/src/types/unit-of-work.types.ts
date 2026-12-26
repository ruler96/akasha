export type WriteOperation = object;

export type MemoryWriteOperation = { apply: () => void; revert: () => void };
