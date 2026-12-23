import { describe } from 'vitest';
import { ChunkKind } from '../src/chunk-kind';
import { describeChunkKindJudgeContract } from '../test-support/chunk-kind-judge-contract';
import { fakeChunkKindJudgeOf } from '../test-support/fake-chunk-kind-judge';

describe('fake chunk kind judge', () => {
  describeChunkKindJudgeContract({
    implementations: [
      { name: 'fakeChunkKindJudgeOf', judge: fakeChunkKindJudgeOf({ answer: { kind: ChunkKind.Conversation, costUsd: 0 } }) },
    ],
  });
});
