import { expect, it } from 'vitest';
import { JUDGED_CHUNK_KINDS } from '../src/chunk-kind';
import { chunkEdgePromptOf } from '../src/edge-extraction.prompt';
import type { ChunkEdgeExtractor } from '../src/edge-extractor-port';
import { isEdgeExtractionFailure } from '../src/edge-extractor-port';
import { VerificationLanguage } from '../src/verification-language';

const CONTRACT_TEXT = 'Helena é a esposa do dono.';

export function describeChunkEdgeExtractorContract({
  implementations,
}: {
  implementations: { name: string; extractor: ChunkEdgeExtractor }[];
}): void {
  for (const { name, extractor } of implementations) {
    it(`${name} answers a chunk with a judged kind, its edges and the cost`, async () => {
      const outcome = await extractor.extract({
        text: CONTRACT_TEXT,
        language: VerificationLanguage.Portuguese,
        instructions: chunkEdgePromptOf({ chunkKinds: JUDGED_CHUNK_KINDS }),
      });
      if (isEdgeExtractionFailure(outcome)) throw new Error(`the extraction failed: ${outcome.reason}`);
      expect(JUDGED_CHUNK_KINDS).toContain(outcome.kind);
      expect(outcome.edges).toEqual(expect.any(Array));
      expect(outcome.costUsd).toEqual(expect.any(Number));
    });
  }
}
