import type { Domain, MediaType, Sensitivity } from './contract';

export enum SplitPhase {
  Check = 'check',
  Write = 'write',
}

export type SplitProgress = {
  phase: SplitPhase;
  byteOffset: number;
  partsDone: number;
  partCount: number | null;
  heldReason: string | null;
  duplicateCount: number;
  characters: number;
};

export type SplitParent = {
  title: string;
  mediaType: MediaType;
  occurredAt: string | null;
  url: string | null;
  intakeModel: string;
  originalDate: string | null;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
};

export type SplitSibling = { sourceId: string; partIndex: number };
