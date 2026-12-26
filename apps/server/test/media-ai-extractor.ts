import { type MediaTextExtractor, type OwnerLanguagePort, type Pause } from '@akasha/core';
import { classifiedMediaAiOf, extractorOf, htmlTextPortOf, mediaAiOf, providerBudgetOf } from '../src/index';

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
    ai: classifiedMediaAiOf({ ai: mediaAiOf({ ai, budget: providerBudgetOf({ pause }) }) }),
    htmlText: htmlTextPortOf(),
    ownerLanguage,
    visionPrompt,
  });
}
