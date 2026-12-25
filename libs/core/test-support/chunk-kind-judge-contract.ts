import { expect, it } from 'vitest';
import { JUDGED_CHUNK_KINDS } from '../src/chunk-kind';
import type { ChunkKindJudge } from '../src/edge-extractor-port';
import { isEdgeExtractionFailure } from '../src/edge-extractor-port';
import { chunkKindPromptOf } from '../src/edge-extraction.prompt';

const CONTRACT_TEXT = 'Helena é a esposa do dono.';

export function describeChunkKindJudgeContract({ implementations }: { implementations: { name: string; judge: ChunkKindJudge }[] }): void {
  for (const { name, judge } of implementations) {
    it(`${name} judges a chunk with a judged kind and the cost`, async () => {
      const outcome = await judge.judge({ text: CONTRACT_TEXT, instructions: chunkKindPromptOf({ chunkKinds: JUDGED_CHUNK_KINDS }) });
      if (isEdgeExtractionFailure(outcome)) throw new Error(`the judgment failed: ${outcome.reason}`);
      expect(JUDGED_CHUNK_KINDS).toContain(outcome.kind);
      expect(outcome.costUsd).toEqual(expect.any(Number));
    });
  }
}
