import type { NotImportedReason } from '@akasha/core';
import type { ImportRefusal, ImportFailure } from './import-command.types';
import type { RenditionFailure } from './rendition-attach.types';

export type NotImportedItem = {
  box: string;
  name: string;
  mime: string;
  size: number;
  sha256: string;
  reason: NotImportedReason;
  detail: string | null;
};

export type WatchImportOutcome = {
  refusedMedia: ImportRefusal[];
  renditionFailures: RenditionFailure[];
  failures: ImportFailure[];
};
