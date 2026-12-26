import { completionChunkEdgeExtractorOf, completionChunkKindJudgeOf, type EdgeCompletionPort } from '@akasha/core';
import { type OptionalChunkEdgeModels } from './types/brain-dependencies.types';

export function chunkEdgeModelsOver({
  isConfigured,
  completionOf,
}: {
  isConfigured: boolean;
  completionOf: () => EdgeCompletionPort;
}): OptionalChunkEdgeModels {
  if (!isConfigured) return null;
  const completion = completionOf();
  return { extractor: completionChunkEdgeExtractorOf({ completion }), judge: completionChunkKindJudgeOf({ completion }) };
}
