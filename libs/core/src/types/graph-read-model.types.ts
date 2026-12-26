import type { BoxScope } from './boxes.types';
import type { ChunkKind } from '../chunk-kind';
import type { Domain, RelationKind, Sensitivity } from '../contract';
import type { FactStatus, ReviewOrigin } from '../graph-enums';
import type { ActiveEdgeStatuses } from './graph-state-rules.types';
import type { VisibleOriginPolicy } from './graph-state-rules.types';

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
  reviewOrigin: ReviewOrigin;
  confidence: number | null;
  evidence: string | null;
  sourceId: string;
};

export type EdgeAccessRow = {
  id: number;
  status: FactStatus;
  reviewOrigin: ReviewOrigin;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
};

export type PathRow = { entityId: number; depth: number; edgeTrail: string };

export type IdentityLinkRow = { entityId: number; name: string; box: string };

export type PathQuery = {
  entityId: number;
  depth: number;
  limit: number;
  boxId: number;
  asOf: string;
  targetEntityId?: number;
  boxScope?: BoxScope;
  visibility: VisibleOriginPolicy;
  activeEdgeStatuses: ActiveEdgeStatuses;
};

export type NeighborEdgesQuery = {
  entityId: number;
  boxId: number | null;
  asOf: string;
  relation?: RelationKind;
  limit: number;
  boxScope: BoxScope;
  visibility: VisibleOriginPolicy;
  activeEdgeStatuses: ActiveEdgeStatuses;
};

export type EdgesBetweenQuery = {
  entityId: number;
  otherEntityId: number;
  boxId: number | null;
  limit: number;
  boxScope: BoxScope;
  visibility: VisibleOriginPolicy;
};
