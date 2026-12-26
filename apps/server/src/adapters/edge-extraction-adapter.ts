import { OPENROUTER_EDGE_MODEL } from '@akasha/edge-extractor-openrouter';
import { openRouterEdgeCompletionOf } from '@akasha/edge-extractor-openrouter/adapters';
import { CHUNK_EDGE_PROMPT_VERSION, clientEdgeExtractionPromptOf, type ChunkJudgmentIdentity, type EdgeCompletionPort } from '@akasha/core';
import { type ClientEdgePromptOf } from '../types/edge-client-claim.types';
import { EDGE_MODEL_GATEWAY_KEY_MISSING_MESSAGE } from '../constants';
import { serverEnvironmentOf } from './environment';

export function edgeExtractionIdentityOf(): ChunkJudgmentIdentity {
  return { model: OPENROUTER_EDGE_MODEL, promptVersion: CHUNK_EDGE_PROMPT_VERSION };
}

export function clientEdgePromptFactoryOf(): ClientEdgePromptOf {
  return clientEdgeExtractionPromptOf;
}

export function edgeCompletionOf({ env }: { env: Cloudflare.Env }): EdgeCompletionPort {
  const apiKey = env.OPENROUTER_API_KEY;
  if (apiKey === undefined) throw new Error(EDGE_MODEL_GATEWAY_KEY_MISSING_MESSAGE);
  const baseUrl = serverEnvironmentOf({ env }).configuration().modelGatewayBaseUrl;
  return openRouterEdgeCompletionOf({ apiKey, baseUrl });
}
