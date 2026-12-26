import { type ChunkKind, type VerificationLanguage } from '@akasha/core';

export type ClaimedEdgeWindow = { index: number; text: string };

export type ClaimedEdgeJob = {
  jobId: number;
  leaseId: string;
  sourceId: string;
  language: VerificationLanguage;
  ignoredKinds: ChunkKind[];
  windowCount: number;
  instructions: string;
};

export type ClientEdgePromptOf = ({ ignoredKinds }: { ignoredKinds: ChunkKind[] }) => string;
