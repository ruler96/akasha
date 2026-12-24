import { directionOf, FactStatus, ReviewOrigin, type EdgeRow, type RelationDirection, type RelationKind } from '@akasha/core';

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

export function relationshipView({ edge, viewpointEntityId }: { edge: EdgeRow; viewpointEntityId: number }): RelationshipView {
  const isFromViewpoint = edge.fromEntityId === viewpointEntityId;
  return {
    id: edge.id,
    relation: edge.relation,
    label: edge.label,
    direction: directionOf({ relation: edge.relation, fromEntityId: edge.fromEntityId, viewpointEntityId }),
    other: isFromViewpoint ? edge.toName : edge.fromName,
    validFrom: edge.validFrom,
    validTo: edge.validTo,
    status: edge.status,
    reviewedByOwner: edge.status !== FactStatus.Proposed && edge.reviewOrigin === ReviewOrigin.Owner,
    confidence: edge.confidence,
    evidence: edge.evidence,
    sourceId: edge.sourceId,
  };
}
