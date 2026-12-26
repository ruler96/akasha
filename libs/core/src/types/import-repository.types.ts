import type { Domain, Sensitivity } from '../contract';

export type CurrentSource = { id: string; contentHash: string };

export type ProposedBySource = {
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  facts: number;
  relationships: number;
};

export type AcceptSelection = { sourceIds: string[]; externalReferencePrefix: string | null };
