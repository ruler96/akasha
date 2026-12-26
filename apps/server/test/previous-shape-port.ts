import type { Domain, RelationKind, Sensitivity } from '@akasha/core';

type LegacySource = { id: string; domain: Domain; sensitivity: Sensitivity };

type LegacyEntity = { id: number; name: string; domain: Domain; sensitivity: Sensitivity; sourceId: string };

type LegacyFact = {
  id: number;
  subjectId: number;
  object: string;
  indexText: string;
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
};

type LegacyEdge = {
  id: number;
  fromEntityId: number;
  toEntityId: number;
  relation: RelationKind;
  domain: Domain;
  sensitivity: Sensitivity;
};

type LegacyCommitment = {
  ownerEntityId: number;
  description: string;
  dueDate: string;
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
};

type LegacyRows = {
  sources: LegacySource[];
  entities: LegacyEntity[];
  facts: LegacyFact[];
  edges: LegacyEdge[];
  commitments: LegacyCommitment[];
};

export type PreviousShapePort = {
  revert(): void;
  seedLegacyRows({ rows }: { rows: LegacyRows }): void;
};
