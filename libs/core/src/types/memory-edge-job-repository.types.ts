import { EdgeJobState } from '../edge-job';
import { type EdgeRejection } from '../edge-extractor-port';

export type StoredEdgeJob = {
  id: number;
  sourceId: string;
  contentSha256: string;
  promptVersion: string;
  model: string;
  state: EdgeJobState;
  attempts: number;
  lastError: string | null;
  costUsd: number;
  startedAt: string | null;
  updatedAt: string;
  rejections: EdgeRejection[];
  leaseId: string | null;
};
