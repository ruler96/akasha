import type { ChunkJudgmentIdentity, Embedder, MediaTextExtractor, OwnerLanguagePort, Pause } from '@akasha/core';

type VisionExtractorInput = {
  ai: Ai | undefined;
  pause: Pause;
  ownerLanguage: OwnerLanguagePort;
  visionPrompt: string;
};

export type ExtractionTestPort = {
  plainTextExtractor(): MediaTextExtractor;
  extractorOf(input: VisionExtractorInput): MediaTextExtractor;
  embedderOf({ ai }: { ai: Ai }): Embedder;
  edgeExtractionIdentityOf(): ChunkJudgmentIdentity;
};
