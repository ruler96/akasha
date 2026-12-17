import type { Domain, FactStatus, Sensitivity } from '@akasha/core';

export type FactRow = {
  id: number;
  predicate: string;
  object: string;
  validFrom: string;
  validTo: string | null;
  status: FactStatus;
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
  entityId: number;
  boxId: number;
  supersededBy: number | null;
};
