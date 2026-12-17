import { directionOf, type RelationDirection, type RelationKind } from '@akasha/core';

export type EdgeRow = {
  id: number;
  fromEntityId: number;
  toEntityId: number;
  fromName: string;
  toName: string;
  relation: RelationKind;
  label: string | null;
  validFrom: string;
  validTo: string | null;
  status: string;
  confidence: number;
  evidence: string;
  sourceId: string;
};

export type RelationshipView = {
  id: number;
  relation: RelationKind;
  label: string | null;
  direction: RelationDirection;
  other: string;
  validFrom: string;
  validTo: string | null;
  status: string;
  confidence: number;
  evidence: string;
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
    confidence: edge.confidence,
    evidence: edge.evidence,
    sourceId: edge.sourceId,
  };
}
