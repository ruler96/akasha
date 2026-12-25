import { describe, expect, it } from 'vitest';
import { ExtractionOutcome, MediaKind, PDF_MIME, TEXT_LAYER_MIME, type ExtractionInput } from '@akasha/core';
import { markerTextExtractorOf } from '../e2e/adapters/marker-text-extractor';

function inputOf({ kind, mime, name, text }: { kind: MediaKind; mime: string; name: string; text: string }): ExtractionInput {
  return { kind, mime, name, bytes: new TextEncoder().encode(text).buffer };
}

describe('marker text extractor', () => {
  it('reports a scanned document as having no text', async () => {
    const extracted = await markerTextExtractorOf().extract(
      inputOf({ kind: MediaKind.Document, mime: PDF_MIME, name: 'scan.pdf', text: '' }),
    );
    expect(extracted).toEqual({ outcome: ExtractionOutcome.NoText });
  });

  it('returns the text layer of a text file as it is', async () => {
    const extracted = await markerTextExtractorOf().extract(
      inputOf({ kind: MediaKind.Document, mime: TEXT_LAYER_MIME, name: 'layer.pdf', text: 'camada' }),
    );
    expect(extracted).toEqual({ outcome: ExtractionOutcome.Text, text: 'camada' });
  });

  it('marks any other media with its name', async () => {
    const extracted = await markerTextExtractorOf().extract(
      inputOf({ kind: MediaKind.Image, mime: 'image/png', name: 'foto.png', text: '' }),
    );
    expect(extracted).toEqual({ outcome: ExtractionOutcome.Text, text: 'EXTRATO DE TESTE foto.png' });
  });
});
