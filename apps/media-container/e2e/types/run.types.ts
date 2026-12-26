import { PreparationStatus } from '../../src/constants';

export type ManifestEntry = { file: string; mime: string; size: number; durationSeconds: number | null };

export type ReportedRendition = { name: string; mime: string; size: number };

export type StatusBody = { status: PreparationStatus; reason: string | null; renditions: ReportedRendition[] };

export type Measurement = {
  file: string;
  wallSeconds: number;
  peakMemoryMebibytes: number;
  renditions: ReportedRendition[];
  failures: string[];
};
