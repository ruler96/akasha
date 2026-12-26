import type { Domain, RelationKind, Sensitivity } from '../contract';
import type { CommitmentStatus, EnrichmentStatus, EvidenceKind, FactStatus, ReviewOrigin } from '../graph-enums';

type MemoryGraphSource = { id: string };

type MemoryGraphQueueItem = { sourceId: string; status: EnrichmentStatus };

export type MemoryGraphEntity = {
  id: number;
  canonicalName: string;
  boxId: number;
  domain: Domain;
  sensitivity: Sensitivity;
  originSourceId: string;
};

type MemoryGraphAlias = { entityId: number; alias: string; originSourceId: string };

type MemoryGraphEntityName = { entityId: number; name: string; boxId: number };

export type MemoryGraphFact = {
  id: number;
  subjectEntityId: number;
  predicate: string;
  objectText: string;
  validFrom: string;
  validTo: string | null;
  supersededBy: number | null;
  status: FactStatus;
  sourceId: string;
  boxId: number;
  domain: Domain;
  sensitivity: Sensitivity;
};

type MemoryGraphEdge = {
  label: string | null;
  id: number;
  fromEntityId: number;
  toEntityId: number;
  relation: RelationKind;
  validFrom: string;
  status: FactStatus;
  reviewOrigin: ReviewOrigin;
  sourceId: string;
  boxId: number;
  domain: Domain;
  sensitivity: Sensitivity;
};

type MemoryIdentityLink = { entityAId: number; entityBId: number; confirmedAt: string };

type MemoryGraphEvidence = {
  id: number;
  sourceId: string;
  kind: EvidenceKind;
  quote: string;
  isoDate: string | null;
  boxId: number;
  domain: Domain;
  sensitivity: Sensitivity;
};

type MemoryGraphCommitment = {
  id: number;
  ownerEntityId: number;
  description: string;
  dueDate: string;
  status: CommitmentStatus;
  sourceId: string;
  boxId: number;
  domain: Domain;
  sensitivity: Sensitivity;
};

type MemoryEdgeOrigin = {
  id: number;
  edgeId: number;
  sourceId: string;
  windowIndex: number | null;
  windowSha256: string | null;
  promptVersion: string | null;
};

export type MemoryGraphState = {
  sources: MemoryGraphSource[];
  edgeOrigins: MemoryEdgeOrigin[];
  queue: MemoryGraphQueueItem[];
  entities: MemoryGraphEntity[];
  entityNames: MemoryGraphEntityName[];
  aliases: MemoryGraphAlias[];
  facts: MemoryGraphFact[];
  edges: MemoryGraphEdge[];
  identityLinks: MemoryIdentityLink[];
  evidence: MemoryGraphEvidence[];
  commitments: MemoryGraphCommitment[];
};
