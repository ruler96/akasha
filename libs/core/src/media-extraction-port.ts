import type { ExtractionInput, ExtractedText } from './media-extraction';

export interface MediaTextExtractor {
  extract(input: ExtractionInput): Promise<ExtractedText>;
}
