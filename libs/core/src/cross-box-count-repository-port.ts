import type { CrossBoxCounts } from './types/cross-box-count-repository.types';

export type CrossBoxCountRepository = {
  counts: () => Promise<CrossBoxCounts>;
};
