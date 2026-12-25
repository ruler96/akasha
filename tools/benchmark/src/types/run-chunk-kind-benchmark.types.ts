import { type ChunkPrediction } from '../chunk-kind-summary';

export type ExtractorPrediction = ChunkPrediction & { edgeCount: number };
