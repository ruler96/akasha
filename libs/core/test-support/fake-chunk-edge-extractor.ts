import type { ChunkEdgeExtraction, ChunkEdgeExtractor, ChunkJudgmentIdentity, EdgeExtractionFailure } from '../src/edge-extractor-port';

const FAKE_CHUNK_EXTRACTION_IDENTITY: ChunkJudgmentIdentity = { model: 'fake-extractor', promptVersion: 'fake-v1' };

export function fakeChunkEdgeExtractorOf({ answer }: { answer: ChunkEdgeExtraction | EdgeExtractionFailure }): ChunkEdgeExtractor {
  return {
    identity: FAKE_CHUNK_EXTRACTION_IDENTITY,
    extract: async () => answer,
  };
}
