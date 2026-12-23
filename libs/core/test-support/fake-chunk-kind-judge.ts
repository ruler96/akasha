import type { ChunkKindJudge, ChunkKindJudgment, EdgeExtractionFailure } from '../src/edge-extractor-port';

export function fakeChunkKindJudgeOf({ answer }: { answer: ChunkKindJudgment | EdgeExtractionFailure }): ChunkKindJudge {
  return {
    judge: async () => answer,
  };
}
