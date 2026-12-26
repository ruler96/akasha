import type { EntityKind, FactStatus } from '../graph-enums';
import type { Domain, MediaType, RelationKind, Sensitivity } from '../contract';
import type { Excerpt } from './segments.types';

export type IntakeInsert = {
  sourceId: string;
  mediaType: MediaType;
  contentHash: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  at: string;
  excerpts: Excerpt[];
  title: string;
  occurredAt: string | null;
  url: string | null;
  intakeModel: string;
  injectionSuspected: boolean;
  divergences: string[];
  originalDate: string | null;
  externalReference: string | null;
};

export type EntityRequest = { name: string; aliases: string[]; kind: EntityKind };

type EntityLocator = { name: string; boxId: number };

export type EntityReference = { entityId: number } | EntityLocator;

export type EntityTarget = { name: string; reference: EntityReference };

export type ResolvedEntity = { entityId: number; name: string; kind: string; boxId: number };

export type ProposedFact = {
  predicate: string;
  object: string;
  validFrom: string;
  confidence: number;
  validTo?: string | null;
  status?: FactStatus;
};

export type ProposedRelationship = {
  relation: RelationKind;
  label: string | null;
  validFrom: string;
  validTo: string | null;
  confidence: number;
  evidence: string;
};
