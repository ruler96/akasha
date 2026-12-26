import type { Domain, Sensitivity } from '../contract';

export type ChainSource = {
  sourceId: string;
  boxId: number;
  contentHash: string;
  externalReference: string | null;
  supersededBy: string | null;
};

export type MovableSource = { sourceId: string; boxId: number };

export type MoveTarget = { boxId: number; domain: Domain; sensitivity: Sensitivity };

export type MoveSource = { sourceId: string; fromBoxId: number };
