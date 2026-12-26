import { type MediaTextExtractor, type OwnerLanguagePort, type Pause } from '@akasha/core';
import { mediaAiOf } from '../../src/adapters/media-ai-adapter';
import { htmlTextPortOf } from '../../src/adapters/html-text-adapter';
import { mediaTextExtractorOf } from '../../src/media-text-extraction';

export function extractorOf({
  ai,
  pause,
  ownerLanguage,
  visionPrompt,
}: {
  ai: Ai | undefined;
  pause: Pause;
  ownerLanguage: OwnerLanguagePort;
  visionPrompt: string;
}): MediaTextExtractor {
  return mediaTextExtractorOf({ mediaAi: mediaAiOf({ ai, pause }), htmlText: htmlTextPortOf(), ownerLanguage, visionPrompt });
}
