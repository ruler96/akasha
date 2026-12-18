import type { ExtractedText, ExtractionInput, MediaTextExtractor, MediaTiler } from './media-extraction';

export function joinBandTextsOf({ bandTexts }: { bandTexts: string[] }): string {
  throw new Error('joinBandTextsOf is not implemented');
}

export async function extractWithTilesOf({
  extractor,
  tiler,
  input,
}: {
  extractor: MediaTextExtractor;
  tiler: MediaTiler | null;
  input: ExtractionInput;
}): Promise<ExtractedText> {
  throw new Error('extractWithTilesOf is not implemented');
}
