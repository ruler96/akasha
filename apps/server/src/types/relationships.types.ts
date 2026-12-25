import { type RelationDirection, type RelationKind } from '@akasha/core';

export type RelationshipView = {
  id: number;
  relation: RelationKind;
  label: string | null;
  direction: RelationDirection;
  other: string;
  validFrom: string;
  validTo: string | null;
  status: string;
  reviewedByOwner: boolean;
  confidence: number | null;
  evidence: string | null;
  sourceId: string;
};
