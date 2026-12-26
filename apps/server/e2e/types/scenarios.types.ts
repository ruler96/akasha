import { MediaType, type Clock, type Pause } from '@akasha/core';
import type { Fetcher } from '@akasha/client';
import type { MediaInspectionPort } from '../media-inspection-port';

export type ScenarioPorts = {
  fetcher: Fetcher;
  pause: Pause;
  clock: Clock;
  origin: string;
  port: number;
  inspectorPort: number;
  mediaInspection: MediaInspectionPort;
};

export type ManifestEntry = { file: string; mime: string; size: number };

export type TotalityEntry = { sourceType: MediaType; file: string | null; mime: string; lastPartTerm?: string };

export type Fixture = {
  sourceType: MediaType;
  file: string | null;
  mime: string;
  size: number;
  sha256: string | null;
  lastPartTerm?: string;
};

export type MediaFixture = Fixture & { file: string; sha256: string };

export type Toolbox = { call: (input: { name: string; args: Record<string, unknown> }) => Promise<unknown>; ownerId: string };

export type FileReport = {
  file: string;
  sourceType: MediaType;
  size: number;
  importToDoneSeconds: number;
  renditions: number;
  statuses: Record<string, number>;
  preparation: string;
  searchVerified: boolean;
  parts: number;
  partSearchVerified: boolean;
  lastPartSearchVerified: boolean | null;
  renditionMimes: Record<string, number>;
  jobReasons: Record<string, string>;
  workerPeakMebibytes: number;
  containerPeakMebibytes: number;
};

export type IntakeContract = {
  unsupportedSha256: string;
  outcome: string;
  sourceId: string | null;
  refusedMedia: { sha256: string; reason: string }[];
  blankJobs: { status: string; reason: string | null }[];
};
