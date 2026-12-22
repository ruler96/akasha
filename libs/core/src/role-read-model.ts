import type { GrantScope } from './boxes';
import type { Domain, MediaType, RelationKind, Sensitivity } from './contract';
import type { CommitmentStatus, EnrichmentStatus, FactStatus } from './graph-enums';
import type { ReadableSourceRow, SourceMediaRow } from './role-queries';

export type RoleFact = {
  id: number;
  predicate: string;
  object: string;
  validFrom: string;
  validTo: string | null;
  status: FactStatus;
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
};

export type RoleFactDetail = RoleFact & { entityId: number; boxId: number; supersededBy: number | null };

export type RoleCommitment = {
  id: number;
  owner: string;
  description: string;
  dueDate: string;
  status: CommitmentStatus;
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
};

export type RoleSource = { id: string; mediaType: MediaType; domain: Domain; sensitivity: Sensitivity; boxId: number };

export type RoleQueueItem = { itemId: string; status: EnrichmentStatus; domain: Domain; sensitivity: Sensitivity; boxId: number };

export type RolePendingItem = {
  itemId: string;
  mediaType: MediaType;
  text: string;
  queuedAt: string;
  domain: Domain;
  sensitivity: Sensitivity;
};

export type RoleRecentSource = { title: string; occurredAt: string | null; ingestedAt: string };

export type RoleQueuedSource = { itemId: string };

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

export type RoleReadModel = {
  neighborEdges({
    scope,
    entityId,
    boxId,
    asOf,
    limit,
  }: {
    scope: GrantScope;
    entityId: number;
    boxId: number;
    asOf: string;
    limit: number;
  }): Promise<EdgeRow[]>;
  edgesBetween({
    scope,
    entityId,
    otherEntityId,
    boxId,
    limit,
  }: {
    scope: GrantScope;
    entityId: number;
    otherEntityId: number;
    boxId: number;
    limit: number;
  }): Promise<EdgeRow[]>;
  timeline({ scope, entityId, limit }: { scope: GrantScope; entityId: number; limit: number }): Promise<RoleFact[]>;
  currentFacts({ scope, entityId, limit }: { scope: GrantScope; entityId: number; limit: number }): Promise<RoleFact[]>;
  openCommitments({
    scope,
    entityId,
    from,
    until,
    limit,
  }: {
    scope: GrantScope;
    entityId: number | undefined;
    from: string;
    until: string;
    limit: number;
  }): Promise<RoleCommitment[]>;
  source({ scope, sourceId }: { scope: GrantScope; sourceId: string }): Promise<RoleSource | null>;
  fact({ scope, factId }: { scope: GrantScope; factId: number }): Promise<RoleFactDetail | null>;
  pending({ scope, limit }: { scope: GrantScope; limit: number }): Promise<RolePendingItem[]>;
  queueItem({ scope, sourceId }: { scope: GrantScope; sourceId: string }): Promise<RoleQueueItem | null>;
  queuedSources({ scope, sourceIds, limit }: { scope: GrantScope; sourceIds: string[]; limit: number }): Promise<RoleQueuedSource[]>;
  recentSources({ scope, boxId, limit }: { scope: GrantScope; boxId: number; limit: number }): Promise<RoleRecentSource[]>;
  readableSource({ scope, sourceId }: { scope: GrantScope; sourceId: string }): Promise<ReadableSourceRow | null>;
  sourceMedia({ sourceId }: { sourceId: string }): Promise<SourceMediaRow[]>;
};
