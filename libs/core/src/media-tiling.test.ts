import { describe, expect, it } from 'vitest';
import { ExtractionOutcome, MediaKind, TransientExtractionError, VisionTruncatedError } from './media-extraction';
import type { ExtractionInput } from './types/media-extraction.types';
import type { MediaTextExtractor } from './media-extraction-port';
import { MEDIA_VISION_TILE_COUNT, MEDIA_VISION_TILE_SEAM_SEARCH_LINES } from './constants';
import { extractWithTilesOf, joinBandTextsOf } from './media-tiling';

const PAGE_LINES = ['Linha 01', 'Linha 02', 'Linha 03', 'Linha 04', 'Linha 05', 'Linha 06'];
const INPUT: ExtractionInput = {
  bytes: new TextEncoder().encode('dense page').buffer,
  mime: 'image/png',
  kind: MediaKind.Image,
  name: 'sha',
};

function textOf({ bytes }: { bytes: ArrayBuffer }): string {
  return new TextDecoder().decode(bytes);
}

describe('joinBandTextsOf', () => {
  it('keeps the text of one band as it is', () => {
    expect(joinBandTextsOf({ bandTexts: [PAGE_LINES.join('\n')] })).toBe(PAGE_LINES.join('\n'));
  });

  it('drops the lines that the next band repeats from the end of the previous one', () => {
    const first = PAGE_LINES.slice(0, 4).join('\n');
    const second = PAGE_LINES.slice(2).join('\n');
    expect(joinBandTextsOf({ bandTexts: [first, second] })).toBe(PAGE_LINES.join('\n'));
  });

  it('keeps every line when two bands share none', () => {
    const first = 'Alfa\nBeta\nGama';
    const second = 'Delta\nEpsilon\nZeta';
    expect(joinBandTextsOf({ bandTexts: [first, second] })).toBe(`${first}\n${second}`);
  });

  it('keeps a single shared line, since one line may be a real repeat and a duplicate is harmless', () => {
    expect(joinBandTextsOf({ bandTexts: ['Alfa\nTotal: 10', 'Total: 10\nBeta'] })).toBe('Alfa\nTotal: 10\nTotal: 10\nBeta');
  });

  it('joins three bands in order and drops each overlap once', () => {
    const lines = Array.from({ length: 12 }, (_, index) => `Item ${index + 1}`);
    const bands = [lines.slice(0, 6), lines.slice(4, 10), lines.slice(8)].map((band) => band.join('\n'));
    expect(joinBandTextsOf({ bandTexts: bands })).toBe(lines.join('\n'));
  });

  it('drops only the shared block of the next band and keeps the lines a band adds above it', () => {
    const first = ['Linha 059', 'Linha 060', 'Linha 061', 'Linha 062', 'Linha 063'].join('\n');
    const second = ['Cabeçalho novo', 'Linha 060', 'Linha 061', 'Linha 062', 'Linha 063', 'Linha 064'].join('\n');
    expect(joinBandTextsOf({ bandTexts: [first, second] })).toBe(
      ['Linha 059', 'Linha 060', 'Linha 061', 'Linha 062', 'Linha 063', 'Cabeçalho novo', 'Linha 064'].join('\n'),
    );
  });

  it('keeps the lines a band adds above its shared block, and drops the blank ones', () => {
    const first = ['Linha 059', 'Linha 060', 'Linha 061', 'Linha 062', 'Linha 063'].join('\n');
    const second = ['A imagem contém uma lista', '', 'Linha 060', 'Linha 061', 'Linha 062', 'Linha 063', 'Linha 064'].join('\n');
    expect(joinBandTextsOf({ bandTexts: [first, second] })).toBe(
      ['Linha 059', 'Linha 060', 'Linha 061', 'Linha 062', 'Linha 063', 'A imagem contém uma lista', 'Linha 064'].join('\n'),
    );
  });

  it('finds the seam when the previous band ends with a line of its own that the next band does not repeat', () => {
    const first = ['Linha 059', 'Linha 060', 'Linha 061', 'Linha 062', 'A imagem mostra uma lista'].join('\n');
    const second = ['Linha 060', 'Linha 061', 'Linha 062', 'Linha 063'].join('\n');
    expect(joinBandTextsOf({ bandTexts: [first, second] })).toBe(
      ['Linha 059', 'Linha 060', 'Linha 061', 'Linha 062', 'A imagem mostra uma lista', 'Linha 063'].join('\n'),
    );
  });

  it('does not look for the seam past its search window', () => {
    const first = ['Alfa', 'Beta', 'Gama'].join('\n');
    const filler = Array.from({ length: MEDIA_VISION_TILE_SEAM_SEARCH_LINES }, (_, index) => `Ruido ${index}`);
    const second = [...filler, 'Alfa', 'Beta'].join('\n');
    expect(joinBandTextsOf({ bandTexts: [first, second] })).toBe(`${first}\n${second}`);
  });

  it('does not take a block of one repeated line for a seam, since the repeats may be real lines', () => {
    expect(joinBandTextsOf({ bandTexts: ['x\nx\nx', 'x\nx\nx\ny'] })).toBe('x\nx\nx\nx\nx\nx\ny');
  });

  it('ignores blank lines when it looks for the overlap', () => {
    expect(joinBandTextsOf({ bandTexts: ['Alfa\n\nBeta\nGama', '\nBeta\nGama\nDelta'] })).toBe('Alfa\n\nBeta\nGama\nDelta');
  });
});

describe('extractWithTilesOf', () => {
  function truncatingExtractor(): { extractor: MediaTextExtractor; calls: ExtractionInput[] } {
    const calls: ExtractionInput[] = [];
    return {
      calls,
      extractor: {
        extract: async (input) => {
          calls.push(input);
          if (input.bytes.byteLength === INPUT.bytes.byteLength)
            throw new VisionTruncatedError('Vision answer was cut at the completion limit');
          return { outcome: ExtractionOutcome.Text, text: textOf({ bytes: input.bytes }) };
        },
      },
    };
  }

  it('reads a dense image in bands when the answer is cut at the limit, and joins the text in order', async () => {
    const { extractor, calls } = truncatingExtractor();
    const bands = Array.from({ length: MEDIA_VISION_TILE_COUNT }, (_, index) => ({
      bytes: new TextEncoder().encode(`band ${index}`).buffer,
      mime: 'image/png',
    }));
    const tiled = await extractWithTilesOf({ extractor, tiler: async () => bands, input: INPUT });
    expect(tiled).toEqual({ outcome: ExtractionOutcome.Text, text: 'band 0\nband 1\nband 2' });
    expect(calls.map((call) => call.mime)).toEqual(['image/png', 'image/png', 'image/png', 'image/png']);
  });

  it('gives the bands the same source name and kind as the whole image', async () => {
    const { extractor, calls } = truncatingExtractor();
    await extractWithTilesOf({
      extractor,
      tiler: async () => [{ bytes: new TextEncoder().encode('one').buffer, mime: 'image/png' }],
      input: INPUT,
    });
    expect(calls.slice(1)).toEqual([expect.objectContaining({ name: 'sha', kind: MediaKind.Image })]);
  });

  it('reports no text when no band has text', async () => {
    const extractor: MediaTextExtractor = {
      extract: async (input) => {
        if (input.bytes.byteLength === INPUT.bytes.byteLength) throw new VisionTruncatedError('cut');
        return { outcome: ExtractionOutcome.NoText };
      },
    };
    const tiled = await extractWithTilesOf({
      extractor,
      tiler: async () => [{ bytes: new TextEncoder().encode('blank').buffer, mime: 'image/png' }],
      input: INPUT,
    });
    expect(tiled).toEqual({ outcome: ExtractionOutcome.NoText });
  });

  it('keeps the other outcomes of the whole image as they are', async () => {
    const extractor: MediaTextExtractor = { extract: async () => ({ outcome: ExtractionOutcome.Text, text: 'whole' }) };
    const tiler = async () => {
      throw new Error('tiler must not run');
    };
    expect(await extractWithTilesOf({ extractor, tiler, input: INPUT })).toEqual({ outcome: ExtractionOutcome.Text, text: 'whole' });
  });

  it('rethrows the cut answer when there is no tiler, so the job fails with its reason', async () => {
    const { extractor } = truncatingExtractor();
    await expect(extractWithTilesOf({ extractor, tiler: null, input: INPUT })).rejects.toBeInstanceOf(VisionTruncatedError);
  });

  it('does not tile a band again when a band is cut too, and leaves the transient errors to the retry', async () => {
    const extractor: MediaTextExtractor = {
      extract: async (input) => {
        if (input.bytes.byteLength === INPUT.bytes.byteLength) throw new VisionTruncatedError('cut');
        throw new TransientExtractionError('8005: Internal server error');
      },
    };
    const tiler = async () => [{ bytes: new TextEncoder().encode('band').buffer, mime: 'image/png' }];
    await expect(extractWithTilesOf({ extractor, tiler, input: INPUT })).rejects.toBeInstanceOf(TransientExtractionError);
  });
});
