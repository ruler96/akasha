import type { MediaFile } from './media-file.types';

export type PreparedItem = {
  item: Record<string, unknown>;
  externalReference: string;
  contentHash: string;
  verify: boolean;
  textLength: number;
  mediaFiles: MediaFile[];
};

export type Preparation = { items: PreparedItem[] };
