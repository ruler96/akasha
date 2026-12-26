import { describe } from 'vitest';
import { ChunkKind } from '@akasha/core';
import { describeChunkEdgeExtractorContract, describeChunkKindJudgeContract } from '@akasha/core/test-support';
import { openRouterChunkEdgeExtractorOf, openRouterChunkKindJudgeOf } from './openrouter-edge-extractor-adapter';
import {
  completionOf,
  fakeFetchOf,
  OPENROUTER_TEST_API_KEY,
  OPENROUTER_TEST_BASE_URL,
  OPENROUTER_TEST_COST_USD,
} from '../../test/adapters/openrouter-test-responses';
import { edgeResponsePolicy } from '../edge-response-policy';

describe('OpenRouter chunk contracts', () => {
  const { fetcher } = fakeFetchOf({
    respond: () =>
      completionOf({ content: JSON.stringify({ kind: ChunkKind.Conversation, edges: [] }), costUsd: OPENROUTER_TEST_COST_USD }),
  });
  describeChunkEdgeExtractorContract({
    implementations: [
      {
        name: 'openRouterChunkEdgeExtractorOf',
        extractor: openRouterChunkEdgeExtractorOf({
          apiKey: OPENROUTER_TEST_API_KEY,
          baseUrl: OPENROUTER_TEST_BASE_URL,
          fetcher,
          policy: edgeResponsePolicy,
        }),
      },
    ],
  });
  describeChunkKindJudgeContract({
    implementations: [
      {
        name: 'openRouterChunkKindJudgeOf',
        judge: openRouterChunkKindJudgeOf({
          apiKey: OPENROUTER_TEST_API_KEY,
          baseUrl: OPENROUTER_TEST_BASE_URL,
          fetcher,
          policy: edgeResponsePolicy,
        }),
      },
    ],
  });
});
