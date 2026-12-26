import type { PageBatch } from '@akasha/core';
import { PreparationStatus } from '../constants';

export type Rendition = { name: string; mime: string; size: number; path: string };

export type ActiveWork = { controller: AbortController; settled: Promise<void> };

export type ServiceState = {
  status: PreparationStatus;
  reason: string | null;
  receivedBytes: number;
  isUploading: boolean;
  generation: number;
  renditions: Rendition[];
  note: string | null;
  pageBatch: PageBatch | null;
  work: ActiveWork | null;
};
