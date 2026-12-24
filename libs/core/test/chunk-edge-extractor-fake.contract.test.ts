import { describe } from 'vitest';
import { ChunkKind } from '../src/chunk-kind';
import { describeChunkEdgeExtractorContract } from '../test-support/chunk-edge-extractor-contract';
import { fakeChunkEdgeExtractorOf } from '../test-support/fake-chunk-edge-extractor';

describe('fake chunk edge extractor', () => {
  describeChunkEdgeExtractorContract({
    implementations: [
      {
        name: 'fakeChunkEdgeExtractorOf',
        extractor: fakeChunkEdgeExtractorOf({ answer: { kind: ChunkKind.Conversation, edges: [], rejections: [], costUsd: 0 } }),
      },
    ],
  });
});
