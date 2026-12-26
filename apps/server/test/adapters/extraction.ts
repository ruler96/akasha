import { embedderOf } from '../../src/adapters/embedder-adapter';
import { edgeExtractionIdentityOf } from '../../src/adapters/edge-extraction-adapter';
import { mediaAiOf } from '../../src/adapters/extractor-adapter';
import { htmlTextPortOf } from '../../src/adapters/html-text-adapter';
import { extractorOf, plainTextExtractor, providerBudgetOf } from '../../src/media-text-extractor';
import type { ExtractionTestPort } from '../extraction-port';

export function testExtractionOf(): ExtractionTestPort {
  return {
    plainTextExtractor,
    extractorOf: ({ ai, pause, ownerLanguage, visionPrompt }) =>
      extractorOf({ ai: mediaAiOf({ ai, budget: providerBudgetOf({ pause }) }), htmlText: htmlTextPortOf(), ownerLanguage, visionPrompt }),
    embedderOf,
    edgeExtractionIdentityOf,
  };
}
