import type { ImportSourceKind } from '../import-command';
import type { FloorPolicy } from '../import-floor';
import type { BoxMove } from './import-floor.types';
import type { BoxDifference } from './import-boxes.types';
import type { RenditionFailure, AttachFailure } from './rendition-attach.types';
import type { ImportState } from './import-state.types';
import type { PreparedItem } from './import-plan.types';
import type { MediaFile } from './media-file.types';

export type ImportArguments = {
  kind: ImportSourceKind;
  path: string;
  dryRun: boolean;
  maxVerifyUsd: number | null;
  boxesPath: string | null;
  floorPolicy: FloorPolicy;
  prepareLocally: boolean;
};

export type ImportFailure = { externalReference: string | null; reason: string };

export type ImportRefusal = { externalReference: string | null; sha256: string; reason: string };

export type ImportReport = {
  dryRun: boolean;
  planned: number;
  alreadyDone: number;
  batches: number;
  mediaToUpload: number;
  estimatedVerifyUsd: number;
  created: number;
  skipped: number;
  superseded: number;
  withExceptions: number;
  failures: ImportFailure[];
  refusedMedia: ImportRefusal[];
  moved: BoxMove[];
  boxesCreated: string[];
  boxesDiffering: BoxDifference[];
  attachable: number;
  duplicatesNotAttached: string[];
  attached: number;
  renditionFailures: RenditionFailure[];
  attachFailures: AttachFailure[];
};

export type ImportPlan = { state: ImportState; batches: PreparedItem[][]; files: MediaFile[]; report: ImportReport };

export type VerifyCostEstimator = ({ items }: { items: PreparedItem[] }) => number;
