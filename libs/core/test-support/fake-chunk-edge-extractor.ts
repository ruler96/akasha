import type { ChunkEdgeExtraction, ChunkEdgeExtractor, EdgeExtractionFailure } from '../src/edge-extractor-port';

export function fakeChunkEdgeExtractorOf({ answer }: { answer: ChunkEdgeExtraction | EdgeExtractionFailure }): ChunkEdgeExtractor {
  return {
    extract: async () => answer,
  };
}
