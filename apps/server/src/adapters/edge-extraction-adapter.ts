import { OPENROUTER_EDGE_MODEL } from '@akasha/edge-extractor-openrouter';
import { openRouterChunkEdgeExtractorOf, openRouterChunkKindJudgeOf } from '@akasha/edge-extractor-openrouter/adapters';
import { CHUNK_EDGE_PROMPT_VERSION, clientEdgeExtractionPromptOf, type ChunkJudgmentIdentity } from '@akasha/core';
import type { ClientEdgePromptOf } from '../edge-client-claim';
import type { OptionalChunkEdgeModels } from '../brain-dependencies';
import { serverEnvironmentOf } from './environment';

export function edgeExtractionIdentityOf(): ChunkJudgmentIdentity {
  return { model: OPENROUTER_EDGE_MODEL, promptVersion: CHUNK_EDGE_PROMPT_VERSION };
}

export function clientEdgePromptFactoryOf(): ClientEdgePromptOf {
  return clientEdgeExtractionPromptOf;
}

export function chunkEdgeModelsOf({ env }: { env: Cloudflare.Env }): OptionalChunkEdgeModels {
  const apiKey = env.OPENROUTER_API_KEY;
  if (apiKey === undefined) return null;
  const baseUrl = serverEnvironmentOf({ env }).configuration().modelGatewayBaseUrl;
  return {
    extractor: openRouterChunkEdgeExtractorOf({ apiKey, baseUrl }),
    judge: openRouterChunkKindJudgeOf({ apiKey, baseUrl }),
  };
}
