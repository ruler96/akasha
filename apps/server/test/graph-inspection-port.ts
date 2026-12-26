import type { EntityRole, FactStatus, RelationKind, ReviewOrigin } from '@akasha/core';

export type StoredEdge = {
  relation: string;
  label: string | null;
  status: string;
  evidence: string;
  confidence: number;
  fromName: string;
  toName: string;
};

export type EdgeProvenance = {
  relation: string;
  label: string | null;
  status: string;
  model: string;
  evidence: string;
  sourceId: string;
};

export type EdgeValidFromOrigin = { validFrom: string; origin: string };

export type EdgeReview = { status: string; reviewOrigin: string };

export type OwnerEdgeBoxes = { relation: string; fromBoxId: number; edgeBoxId: number };

export type EntityLocation = { entityId: number; boxId: number };

export type EntityBoxSlug = { id: number; slug: string };

export type GraphInspectionPort = {
  storedEdges(): Promise<StoredEdge[]>;
  edgeProvenance(): Promise<EdgeProvenance[]>;
  edgeIds(): Promise<number[]>;
  edgeTotal(): Promise<number>;
  edgeValidFroms(): Promise<{ validFrom: string }[]>;
  edgeValidFromOrigins(): Promise<EdgeValidFromOrigin[]>;
  edgeReviews(): Promise<EdgeReview[]>;
  edgeReviewsByLabel({ label }: { label: string }): Promise<EdgeReview[]>;
  edgeStatusesById(): Promise<{ id: number; status: string }[]>;
  proposedEdgeLabels({ status }: { status: FactStatus }): Promise<{ label: string | null }[]>;
  edgeCountByStatus({ status }: { status: FactStatus }): Promise<{ count: number }[]>;
  edgeCountByReviewOrigin({ reviewOrigin }: { reviewOrigin: ReviewOrigin }): Promise<{ count: number }[]>;
  edgeBoxSlugsByRelation({ relation }: { relation: RelationKind }): Promise<{ slug: string }[]>;
  ownerEdgeBoxes({ role }: { role: EntityRole }): Promise<OwnerEdgeBoxes[]>;
  edgeOriginCounts(): Promise<{ count: number }[]>;
  edgeOriginWindows({ sourceId }: { sourceId: string }): Promise<{ windowSha256: string }[]>;
  setEdgeReview({ status, reviewOrigin }: { status: FactStatus; reviewOrigin: ReviewOrigin }): Promise<void>;
  entityNames(): Promise<string[]>;
  entityNamesWithRole({ role }: { role: EntityRole }): Promise<{ name: string; role: string }[]>;
  entityBoxIdsWithRole({ role }: { role: EntityRole }): Promise<{ boxId: number }[]>;
  entityBoxSlugsWithRole({ role }: { role: EntityRole }): Promise<{ role: string; box: string }[]>;
  entityLocationByName({ name }: { name: string }): Promise<EntityLocation | null>;
  entityLocationByRole({ role }: { role: EntityRole }): Promise<EntityLocation | null>;
  entityIdsByName({ name }: { name: string }): Promise<{ id: number }[]>;
  entityBoxSlugsByName({ name }: { name: string }): Promise<EntityBoxSlug[]>;
  entityBoxSlugsByNames({ names }: { names: string[] }): Promise<EntityBoxSlug[]>;
  distinctEntityCountByName({ name }: { name: string }): Promise<{ total: number }[]>;
  personEntityIds(): Promise<{ entityId: number }[]>;
  nameBoxIds(): Promise<{ boxId: number }[]>;
  mergeCandidateIds(): Promise<{ id: number }[]>;
  mergeCandidateReasons(): Promise<{ reason: string }[]>;
  mergeCandidateStatuses(): Promise<{ reason: string; status: string }[]>;
  redirectedEntityIds(): Promise<{ legacyEntityId: number }[]>;
  factObjectsWithBoxSlug({ predicate }: { predicate: string }): Promise<{ object: string; slug: string }[]>;
};
