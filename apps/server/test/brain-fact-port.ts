import type { FactStatus } from '@akasha/core';

export type StoredFactRow = { status: string; origin: string; source: string; domain: string; sensitivity: string };

export type FactObjectRow = { status: string; object: string };

export type FactValidityRow = { validTo: string | null; supersededBy: number | null };

export type StoredFact = { status: string; origin: string; subject: number; source: string };

export type FactOfSource = { subject: number; status: string };

export type FactModel = { status: string; model: string };

export type FactVersion = { sourceId: string; object: string; status: string };

export type StoredCommitment = { owner: number; dueDate: string; status: string };

export type StoredEntity = { id: number; kind: string; domain: string; sensitivity: string };

export type EntityAudit = { actor: string; detail: string };

export type StoredEdgeStatus = { status: string; relation: string };

export type FactObjectValidity = { object: string; validTo: string | null };

export type BrainFactPort = {
  factsWithPredicate({ predicate }: { predicate: string }): Promise<StoredFactRow[]>;
  factIdsWithPredicate({ predicate }: { predicate: string }): Promise<number[]>;
  factObjectOf({ factId }: { factId: number }): Promise<FactObjectRow | null>;
  factValidityOf({ factId }: { factId: number }): Promise<FactValidityRow | null>;
  factStatuses({ predicate, subjectEntityId }: { predicate: string; subjectEntityId: number }): Promise<string[]>;
  countFacts({ predicate }: { predicate: string }): Promise<number>;
  countCommitmentsOfSource({ sourceId }: { sourceId: string }): Promise<number>;
  factsOfPredicate({ predicate }: { predicate: string }): Promise<StoredFact[]>;
  factModelsOfPredicate({ predicate }: { predicate: string }): Promise<FactModel[]>;
  factVersionsOfPredicate({ predicate }: { predicate: string }): Promise<FactVersion[]>;
  factCountOfPredicate({ predicate }: { predicate: string }): Promise<number>;
  factCountOfSource({ sourceId }: { sourceId: string }): Promise<number>;
  factsOfSource({ sourceId }: { sourceId: string }): Promise<FactOfSource[]>;
  seededFactCount({ sourceId, boxId }: { sourceId: string; boxId: number }): Promise<number>;
  commitmentsOfSource({ sourceId }: { sourceId: string }): Promise<StoredCommitment[]>;
  evidenceDatesOfSource({ sourceId }: { sourceId: string }): Promise<{ date: string }[]>;
  edges(): Promise<StoredEdgeStatus[]>;
  entityIdsNamed({ name, domain }: { name: string; domain: string }): Promise<{ id: number }[]>;
  entitiesNamed({ name }: { name: string }): Promise<StoredEntity[]>;
  entityDomainsNamed({ name }: { name: string }): Promise<{ domain: string }[]>;
  entityCountWithNamePrefix({ prefix }: { prefix: string }): Promise<number>;
  entityAliases({ entityId }: { entityId: number }): Promise<{ alias: string }[]>;
  entityAudit(): Promise<EntityAudit[]>;
  setFactStatus({ factId, status }: { factId: number; status: FactStatus }): Promise<void>;
  factObjectValidity({ factId }: { factId: number }): Promise<FactObjectValidity[]>;
  factIdsByPredicate({ predicate }: { predicate: string }): Promise<{ id: number }[]>;
  factStatusesById({ factId }: { factId: number }): Promise<{ status: string }[]>;
  acceptFactsByPredicate({ predicate }: { predicate: string }): Promise<void>;
};
