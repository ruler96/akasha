import type { ChunkJudgmentIdentity, ChunkKindJudge, ChunkKindJudgment, EdgeExtractionFailure } from '../src/edge-extractor-port';

const FAKE_CHUNK_JUDGE_IDENTITY: ChunkJudgmentIdentity = { model: 'fake-judge', promptVersion: 'fake-judge-v1' };

export function fakeChunkKindJudgeOf({ answer }: { answer: ChunkKindJudgment | EdgeExtractionFailure }): ChunkKindJudge {
  return {
    identity: FAKE_CHUNK_JUDGE_IDENTITY,
    judge: async () => answer,
  };
}
