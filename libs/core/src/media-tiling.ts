import { MEDIA_VISION_TILE_MIN_SHARED_LINES, MEDIA_VISION_TILE_SEAM_SEARCH_LINES } from './constants';
import { ExtractionOutcome, VisionTruncatedError } from './media-extraction';
import type { ExtractedText, ExtractionInput } from './types/media-extraction.types';
import type { MediaTextExtractor } from './media-extraction-port';
import type { MediaTiler } from './types/media-extraction.types';

function significantIndexesOf({ lines }: { lines: string[] }): number[] {
  return lines.flatMap((line, index) => (line.trim().length === 0 ? [] : [index]));
}

function significantLinesOf({ lines }: { lines: string[] }): string[] {
  return lines.map((line) => line.trim()).filter((line) => line.length > 0);
}

type Seam = { headStart: number; headEnd: number; length: number };

function sharedBlockAt({
  tailTexts,
  tailEnd,
  headTexts,
  headStart,
  length,
}: {
  tailTexts: string[];
  tailEnd: number;
  headTexts: string[];
  headStart: number;
  length: number;
}): boolean {
  const sharedTexts = tailTexts.slice(tailEnd - length + 1, tailEnd + 1);
  const isMatching = sharedTexts.every((line, index) => line === headTexts[headStart + index]);
  return isMatching && new Set(sharedTexts).size > 1;
}

function seamOf({ tailTexts, headTexts }: { tailTexts: string[]; headTexts: string[] }): Seam | null {
  const windowSize = MEDIA_VISION_TILE_SEAM_SEARCH_LINES;
  const tailEnds = Array.from({ length: Math.min(windowSize, tailTexts.length) }, (_, offset) => tailTexts.length - 1 - offset);
  const headStarts = Array.from({ length: Math.min(windowSize, headTexts.length) }, (_, index) => index);
  const seams = tailEnds.flatMap((tailEnd) =>
    headStarts.flatMap((headStart) =>
      Array.from({ length: Math.min(tailEnd + 1, headTexts.length - headStart) }, (_, index) => index + 1)
        .filter((length) => length >= MEDIA_VISION_TILE_MIN_SHARED_LINES)
        .filter((length) => sharedBlockAt({ tailTexts, tailEnd, headTexts, headStart, length }))
        .map((length): Seam => ({ headStart, headEnd: headStart + length - 1, length })),
    ),
  );
  return seams.reduce<Seam | null>((best, seam) => (best === null || seam.length > best.length ? seam : best), null);
}

function appendBandLines({ joined, band }: { joined: string[]; band: string[] }): string[] {
  const seam = seamOf({ tailTexts: significantLinesOf({ lines: joined }), headTexts: significantLinesOf({ lines: band }) });
  if (seam === null) return [...joined, ...band];
  const significantIndexes = significantIndexesOf({ lines: band });
  const sharedStartIndex = significantIndexes.at(seam.headStart);
  const sharedEndIndex = significantIndexes.at(seam.headEnd);
  if (sharedStartIndex === undefined || sharedEndIndex === undefined) return [...joined, ...band];
  const linesAbove = band.slice(0, sharedStartIndex).filter((line) => line.trim().length > 0);
  return [...joined, ...linesAbove, ...band.slice(sharedEndIndex + 1)];
}

export function joinBandTextsOf({ bandTexts }: { bandTexts: string[] }): string {
  return bandTexts.reduce<string[]>((joined, bandText) => appendBandLines({ joined, band: bandText.split('\n') }), []).join('\n');
}

async function bandTextOf({
  extractor,
  input,
  band,
}: {
  extractor: MediaTextExtractor;
  input: ExtractionInput;
  band: { bytes: ArrayBuffer; mime: string };
}): Promise<ExtractedText> {
  return extractor.extract({ bytes: band.bytes, mime: band.mime, kind: input.kind, name: input.name });
}

async function extractBandsOf({
  extractor,
  input,
  bands,
}: {
  extractor: MediaTextExtractor;
  input: ExtractionInput;
  bands: { bytes: ArrayBuffer; mime: string }[];
}): Promise<ExtractedText> {
  const outcomes = await Promise.all(bands.map((band) => bandTextOf({ extractor, input, band })));
  const bandTexts = outcomes.flatMap((outcome) => (outcome.outcome === ExtractionOutcome.Text ? [outcome.text] : []));
  if (bandTexts.length === 0) return { outcome: ExtractionOutcome.NoText };
  return { outcome: ExtractionOutcome.Text, text: joinBandTextsOf({ bandTexts }) };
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
  try {
    return await extractor.extract(input);
  } catch (error) {
    const isTileable = tiler !== null && error instanceof VisionTruncatedError;
    if (!isTileable) throw error;
    return extractBandsOf({ extractor, input, bands: await tiler(input) });
  }
}
