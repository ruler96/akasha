import { type BoxScope } from './types/boxes.types';
import { type IntakeDuplicateReport } from './types/intake-duplicates.types';

export type IntakeDuplicates = {
  report: ({ boxScope, limit }: { boxScope: BoxScope; limit: number }) => Promise<IntakeDuplicateReport>;
};
