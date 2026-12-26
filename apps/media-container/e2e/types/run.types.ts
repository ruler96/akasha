import { PreparationStatus } from '../../src/constants';

export type ManifestEntry = { file: string; mime: string; size: number; durationSeconds: number | null };

export type Rendition = { name: string; mime: string; size: number };

export type StatusBody = { status: PreparationStatus; reason: string | null; renditions: Rendition[] };

export type Measurement = { file: string; wallSeconds: number; peakMemoryMebibytes: number; renditions: Rendition[]; failures: string[] };
