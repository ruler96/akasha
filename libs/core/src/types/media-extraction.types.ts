import type { ExtractionOutcome, MediaKind } from '../media-extraction';

export type TileBand = { bytes: ArrayBuffer; mime: string };

export type MediaTiler = (input: ExtractionInput) => Promise<TileBand[]>;

export type RefusedMedia = { sha256: string; reason: string };

export type ExtractedText = { outcome: ExtractionOutcome.Text; text: string } | { outcome: ExtractionOutcome.NoText };

export type ExtractionInput = { bytes: ArrayBuffer; mime: string; kind: MediaKind; name: string };
