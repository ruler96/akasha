import type { GrantScope } from './boxes';
import type { Domain, RelationKind, Sensitivity } from './contract';
import type { FactStatus } from './graph-enums';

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

export type EdgeAccessRow = { id: number; status: FactStatus; domain: Domain; sensitivity: Sensitivity; boxId: number };

export type PathRow = { entityId: number; depth: number; edgeTrail: string };

export type IdentityLinkRow = { entityId: number; name: string; box: string };

export type PathQuery = {
  entityId: number;
  depth: number;
  limit: number;
  boxId: number;
  asOf: string;
  targetEntityId?: number;
  scope?: GrantScope;
};

export type NeighborEdgesQuery = {
  entityId: number;
  boxId: number;
  asOf: string;
  relation?: RelationKind;
  limit: number;
  scope: GrantScope;
};

export type EdgesBetweenQuery = {
  entityId: number;
  otherEntityId: number;
  boxId: number;
  limit: number;
  scope: GrantScope;
};

export type GraphReadModel = {
  reachedPath: (query: PathQuery) => Promise<PathRow | null>;
  neighborEdges: (query: NeighborEdgesQuery) => Promise<EdgeRow[]>;
  edgesBetween: (query: EdgesBetweenQuery) => Promise<EdgeRow[]>;
  edgesByIds: (query: { edgeIds: number[]; scope: GrantScope }) => Promise<EdgeRow[]>;
  edgeAccess: (query: { edgeId: number; scope: GrantScope }) => Promise<EdgeAccessRow | null>;
  identityLinksOf: (query: { entityId: number; scope: GrantScope }) => Promise<IdentityLinkRow[]>;
};
