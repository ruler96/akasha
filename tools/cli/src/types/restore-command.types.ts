import type { ExportFormat, AnyRestoreRecord } from '@akasha/core';
import type { MediaFile } from './media-file.types';

export type RestorePreparation = {
  format: ExportFormat | undefined;
  records: number;
  batches: AnyRestoreRecord[][];
  files: MediaFile[];
  missingMedia: string[];
};

export type RestoreReport = {
  dryRun: boolean;
  records: number;
  batches: number;
  alreadyDone: number;
  mediaToUpload: number;
  mediaMissing: number;
  restored: number;
};
