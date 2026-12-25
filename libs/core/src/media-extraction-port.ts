import type { ExtractionInput, ExtractedText } from './types/media-extraction.types';

export interface MediaTextExtractor {
  extract(input: ExtractionInput): Promise<ExtractedText>;
}
