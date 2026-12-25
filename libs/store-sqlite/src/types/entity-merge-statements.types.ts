import { MergeOrigin, ReviewState } from '@akasha/core';

export type Merge = { survivorEntityId: number; mergedEntityId: number; mergeOrigin: MergeOrigin; reviewState: ReviewState; at: string };
