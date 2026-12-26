import type { CommitmentStatus, Domain, EntityKind, FactStatus, SearchKind, Sensitivity } from '@akasha/core';

export type SeedEntityName = {
  entityId: number;
  name: string;
  normalizedName: string;
  kind: EntityKind;
  originSourceId: string;
  createdAt: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
};

export type SeedEntityAlias = {
  normalizedAlias: string;
  alias: string;
  entityId: number;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  originSourceId: string;
};

export type SeedFact = {
  id: number;
  subjectEntityId: number;
  predicate: string;
  objectText: string;
  validFrom: string;
  validTo: string | null;
  supersededBy: number | null;
  model: string;
  status: FactStatus;
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
};

export type SeedSearchEntry = {
  text: string;
  kind: SearchKind;
  reference: number;
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
};

export type SeedCommitment = {
  id: number;
  ownerEntityId: number;
  description: string;
  dueDate: string;
  status: CommitmentStatus;
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
};

export type SeedHandoff = {
  id: number;
  title: string;
  goal: string;
  currentState: string;
  decisions: string[];
  nextSteps: string[];
  openQuestions: string[];
  sourceIds: string[];
  model: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  createdAt: string;
};

type SeedHandoffPickup = { id: number; handoffId: number; model: string; pickedUpAt: string };

export type BrainSeed = {
  entityIds: { id: number; createdAt: string }[];
  names: SeedEntityName[];
  aliases: SeedEntityAlias[];
  facts: SeedFact[];
  searchEntries: SeedSearchEntry[];
  commitments: SeedCommitment[];
  handoffs: SeedHandoff[];
  handoffPickups: SeedHandoffPickup[];
};

export type BrainSeedingPort = {
  seed({ seed }: { seed: BrainSeed }): Promise<void>;
};
