import type { Domain, Sensitivity } from '../contract';

export type EdgeSourcePlacement = { domain: Domain; sensitivity: Sensitivity; boxId: number; sourceDate: string | null };

export type EdgeBacklogSource = {
  sourceId: string;
  ingestedAt: string;
  contentHash: string;
  sensitivity: Sensitivity;
  injectionSuspected: boolean;
  text: string;
};

export type EdgeBacklogCursor = { ingestedAt: string; sourceId: string };
