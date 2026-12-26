import { ValidFromOrigin, type EntityReference, type WriteOperation } from '@akasha/core';

export type EndpointResolution = {
  reference: EntityReference;
  operations: WriteOperation[];
  mergeCandidates: { entityId: number; similarity: number }[];
};

export type EdgeValidity = { validFrom: string; origin: ValidFromOrigin };
