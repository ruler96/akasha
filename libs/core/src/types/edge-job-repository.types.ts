import type { EdgeJobState } from '../edge-job';

export type DueEdgeJob = { id: number; sourceId: string; contentSha256: string; promptVersion: string; model: string; attempts: number };

export type LeasedEdgeJob = DueEdgeJob & { leaseId: string; leasedAt: string };

export type FinishEdgeJob = {
  id: number;
  state: EdgeJobState;
  attempts: number;
  lastError: string | null;
  costUsd: number;
  at: string;
};

export type EdgeJobKey = { sourceId: string; contentSha256: string };

export type UngroundedClientJob = EdgeJobKey & { id: number };

export type EdgeJobCount = { state: EdgeJobState; count: number };

export type EdgeJobFailure = { sourceId: string; lastError: string };

export type NewEdgeJob = { sourceId: string; contentSha256: string; promptVersion: string; model: string; attempts: number; at: string };
