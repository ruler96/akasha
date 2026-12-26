import { type ChunkEdgeSource } from './types/chunk-edge-runner.types';

export type ChunkEdgeSourceReader = { readSource: ({ sourceId }: { sourceId: string }) => Promise<ChunkEdgeSource | null> };
