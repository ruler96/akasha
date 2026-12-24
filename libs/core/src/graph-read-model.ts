import type { BoxScope } from './boxes';
import type { ChunkKind } from './chunk-kind';
import type { Domain, RelationKind, Sensitivity } from './contract';
import type { FactStatus, ReviewOrigin } from './graph-enums';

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
  ignoredChunkKinds: ChunkKind[];
};

export type NeighborEdgesQuery = {
  entityId: number;
  boxId: number | null;
  asOf: string;
  relation?: RelationKind;
  limit: number;
  boxScope: BoxScope;
  ignoredChunkKinds: ChunkKind[];
};

export type EdgesBetweenQuery = {
  entityId: number;
  otherEntityId: number;
  boxId: number | null;
  limit: number;
  boxScope: BoxScope;
  ignoredChunkKinds: ChunkKind[];
};

export type GraphReadModel = {
  reachedPath: (query: PathQuery) => Promise<PathRow | null>;
  neighborEdges: (query: NeighborEdgesQuery) => Promise<EdgeRow[]>;
  edgesBetween: (query: EdgesBetweenQuery) => Promise<EdgeRow[]>;
  edgesByIds: (query: { edgeIds: number[]; boxScope: BoxScope; ignoredChunkKinds: ChunkKind[] }) => Promise<EdgeRow[]>;
  edgeAccess: (query: { edgeId: number; boxScope: BoxScope }) => Promise<EdgeAccessRow | null>;
  identityLinksOf: (query: { entityId: number; boxScope: BoxScope }) => Promise<IdentityLinkRow[]>;
  proposedEdgeIds: (query: { limit: number; boxScope: BoxScope }) => Promise<number[]>;
};
