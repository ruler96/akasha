import type { ChunkPrediction } from './chunk-kind-summary.types';

export type ExtractorPrediction = ChunkPrediction & { edgeCount: number };
