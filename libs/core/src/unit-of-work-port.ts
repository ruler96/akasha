import { type WriteOperation } from './types/unit-of-work.types';

export type UnitOfWork = {
  commit: ({ operations }: { operations: WriteOperation[] }) => Promise<void>;
};
