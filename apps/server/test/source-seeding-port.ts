import type { Domain, Sensitivity } from '@akasha/core';

type NoteSeed = {
  sourceId: string;
  contentHash: string;
  ingestedAt: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxSlug: string;
};

type DateEvidenceSeed = {
  sourceId: string;
  isoDate: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxSlug: string;
};

type OpenCommitmentSeed = {
  ownerEntityId: number;
  description: string;
  dueDate: string;
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxSlug: string;
};

export type SourceSeedingPort = {
  insertNote({ note }: { note: NoteSeed }): Promise<void>;
  insertDateEvidence({ evidence }: { evidence: DateEvidenceSeed }): Promise<void>;
  insertOpenCommitment({ commitment }: { commitment: OpenCommitmentSeed }): Promise<void>;
};
