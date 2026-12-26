import type { Domain, MediaType, Sensitivity } from '../contract';
import type { CommitmentStatus, EnrichmentStatus, FactStatus } from '../graph-enums';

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
