import { ChunkKind } from './constants';
import type { VisibleOriginPolicy } from './types/graph-state-rules.types';

export function visibleOriginPolicyOf({ ignoredChunkKinds }: { ignoredChunkKinds: ChunkKind[] }): VisibleOriginPolicy {
  return {
    ignoredKinds: ignoredChunkKinds,
    hidesInjectionSignalled: ignoredChunkKinds.includes(ChunkKind.ManipulationAttempt),
  } as VisibleOriginPolicy;
}
