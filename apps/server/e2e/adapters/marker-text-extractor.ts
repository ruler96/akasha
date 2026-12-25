import {
  ExtractionOutcome,
  MediaKind,
  PDF_MIME,
  TEXT_LAYER_MIME,
  type ExtractedText,
  type ExtractionInput,
  type MediaTextExtractor,
} from '@akasha/core';

const MARKER_PREFIX = 'EXTRATO DE TESTE';

export function markerTextExtractorOf(): MediaTextExtractor {
  return {
    async extract(input: ExtractionInput): Promise<ExtractedText> {
      const isScannedDocument = input.kind === MediaKind.Document && input.mime === PDF_MIME;
      if (isScannedDocument) return { outcome: ExtractionOutcome.NoText };
      if (input.mime === TEXT_LAYER_MIME) return { outcome: ExtractionOutcome.Text, text: new TextDecoder().decode(input.bytes) };
      return { outcome: ExtractionOutcome.Text, text: `${MARKER_PREFIX} ${input.name}` };
    },
  };
}
