import type { MediaPreparationStatus, MediaRenderer } from '../media-preparation';

export type MediaPreparationRow = {
  sha256: string;
  status: MediaPreparationStatus;
  attempts: number;
  uploadedBytes: number;
  renderedBy: MediaRenderer;
  lastError: string | null;
  pageCursor: number;
  pagesTotal: number;
  pagesRendered: number;
};

export type PageBatchProgress = { pageCursor: number; pagesTotal: number; pagesRendered: number };

export type InProgressPreparation = { sourceId: string; pagesRendered: number; pagesTotal: number };
