import { expect, it } from 'vitest';
import { JUDGED_CHUNK_KINDS } from '../src/constants';
import { chunkKindPromptOf } from '../src/prompts/edge-extraction.prompt';
import { CHUNK_KIND_RESPONSE_JSON_SCHEMA } from '../src/edge-response-json-schemas';
import type { ChunkKindJudge } from '../src/edge-extractor-port';
import { isEdgeExtractionFailure } from '../src/edge-extractor-port';

const CONTRACT_TEXT = 'Helena é a esposa do dono.';

export function describeChunkKindJudgeContract({ implementations }: { implementations: { name: string; judge: ChunkKindJudge }[] }): void {
  for (const { name, judge } of implementations) {
    it(`${name} judges a chunk with a judged kind and the cost`, async () => {
      const outcome = await judge.judge({
        text: CONTRACT_TEXT,
        instructions: chunkKindPromptOf(),
        responseSchema: CHUNK_KIND_RESPONSE_JSON_SCHEMA,
      });
      if (isEdgeExtractionFailure(outcome)) throw new Error(`the judgment failed: ${outcome.reason}`);
      if ('emptyChoicesCostUsd' in outcome) throw new Error('the reply had no choices');
      expect(JUDGED_CHUNK_KINDS).toContain(outcome.kind);
      expect(outcome.costUsd).toEqual(expect.any(Number));
    });
  }
}
