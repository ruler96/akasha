import {
  completionChunkEdgeExtractorOf,
  completionChunkKindJudgeOf,
  completionEdgeExtractorOf,
  type ChunkEdgeExtractor,
  type ChunkKindJudge,
  type EdgeExtractor,
} from '@akasha/core';
import { openRouterEdgeCompletionOf } from '../../src/adapters/openrouter-edge-extractor-adapter';
import { OpenRouterFinishReason } from '../../src/adapters/openrouter-enums';

type OpenRouterConnection = { apiKey: string; baseUrl: string; fetcher?: typeof fetch };

export function edgeExtractorOver({ apiKey, baseUrl, fetcher }: OpenRouterConnection): EdgeExtractor {
  return completionEdgeExtractorOf({ completion: openRouterEdgeCompletionOf({ apiKey, baseUrl, fetcher }) });
}

export function chunkEdgeExtractorOver({ apiKey, baseUrl, fetcher }: OpenRouterConnection): ChunkEdgeExtractor {
  return completionChunkEdgeExtractorOf({ completion: openRouterEdgeCompletionOf({ apiKey, baseUrl, fetcher }) });
}

export function chunkKindJudgeOver({ apiKey, baseUrl, fetcher }: OpenRouterConnection): ChunkKindJudge {
  return completionChunkKindJudgeOf({ completion: openRouterEdgeCompletionOf({ apiKey, baseUrl, fetcher }) });
}

export const OPENROUTER_TEST_BASE_URL = 'https://openrouter.test/api/v1';
export const OPENROUTER_TEST_API_KEY = 'fake-key-for-tests';
export const OPENROUTER_TEST_COST_USD = 0.002;

export function completionOf({
  content,
  costUsd,
  finishReason = OpenRouterFinishReason.Stop,
}: {
  content: string;
  costUsd: number;
  finishReason?: OpenRouterFinishReason;
}): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: finishReason }], usage: { cost: costUsd } }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

export function fakeFetchOf({ respond }: { respond: () => Response }): {
  fetcher: typeof fetch;
  requests: { url: string; init: RequestInit }[];
} {
  const requests: { url: string; init: RequestInit }[] = [];
  const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: String(url), init: init ?? {} });
    return respond();
  }) as typeof fetch;
  return { fetcher, requests };
}
