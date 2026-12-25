import type { ExtractionInput } from '../media-extraction';

export type TileBand = { bytes: ArrayBuffer; mime: string };

export type MediaTiler = (input: ExtractionInput) => Promise<TileBand[]>;

export type RefusedMedia = { sha256: string; reason: string };
