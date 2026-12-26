import { describe } from 'vitest';
import { ChunkKind } from '@akasha/core';
import { describeChunkEdgeExtractorContract, describeChunkKindJudgeContract } from '@akasha/core/test-support';
import {
  chunkEdgeExtractorOver,
  chunkKindJudgeOver,
  completionOf,
  fakeFetchOf,
  OPENROUTER_TEST_API_KEY,
  OPENROUTER_TEST_BASE_URL,
  OPENROUTER_TEST_COST_USD,
} from '../../test/adapters/openrouter-test-responses';

describe('OpenRouter chunk contracts', () => {
  const { fetcher } = fakeFetchOf({
    respond: () =>
      completionOf({ content: JSON.stringify({ kind: ChunkKind.Conversation, edges: [] }), costUsd: OPENROUTER_TEST_COST_USD }),
  });
  describeChunkEdgeExtractorContract({
    implementations: [
      {
        name: 'chunkEdgeExtractorOver',
        extractor: chunkEdgeExtractorOver({ apiKey: OPENROUTER_TEST_API_KEY, baseUrl: OPENROUTER_TEST_BASE_URL, fetcher }),
      },
    ],
  });
  describeChunkKindJudgeContract({
    implementations: [
      {
        name: 'chunkKindJudgeOver',
        judge: chunkKindJudgeOver({ apiKey: OPENROUTER_TEST_API_KEY, baseUrl: OPENROUTER_TEST_BASE_URL, fetcher }),
      },
    ],
  });
});
