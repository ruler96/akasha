import { type MediaTextExtractor, type OwnerLanguagePort, type Pause } from '@akasha/core';
import { extractorOf, htmlTextPortOf, mediaAiOf, providerBudgetOf } from '../src/index';

export function fakeAiExtractorOf({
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
  return extractorOf({
    ai: mediaAiOf({ ai, budget: providerBudgetOf({ pause }) }),
    htmlText: htmlTextPortOf(),
    ownerLanguage,
    visionPrompt,
  });
}
