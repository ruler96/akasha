import type { MediaFile } from './media-file.types';
import type { ImportState } from './import-state.types';

export type AttachWork = { completionKey: string; externalReference: string; mediaFiles: MediaFile[] };
export type RenditionFailure = { sha256: string; reason: string };
export type AttachFailure = { externalReference: string; reason: string };
export type RenditionOutcome = {
  state: ImportState;
  attached: number;
  renditionFailures: RenditionFailure[];
  attachFailures: AttachFailure[];
};

export type Attachment = { externalReference: string; sha256s: string[]; renditionOf?: string };
