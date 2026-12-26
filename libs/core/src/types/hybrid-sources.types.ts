import type { SearchOutcome } from './search-sources.types';
import type { VectorLegStatus } from '../graph-enums';

type SearchTimings = { lexicalMilliseconds: number; embeddingMilliseconds: number; vectorMilliseconds: number };

export type HybridSearchOutcome = SearchOutcome & { vectorLeg: VectorLegStatus; timings: SearchTimings };

export type VectorLegOutcome = { status: VectorLegStatus; sourceIds: string[] };
