import type { BoxRecord } from './boxes.types';
import type { Domain, Sensitivity } from '../contract';
import type { EnrichmentStatus, FactStatus, ReviewOrigin } from '../graph-enums';

export type MemorySource = {
  id: string;
  boxId: number;
  domain: Domain;
  sensitivity: Sensitivity;
  injectionSuspected: boolean;
  supersededBy: string | null;
};

type MemoryQueueItem = {
  sourceId: string;
  status: EnrichmentStatus;
  boxId: number;
  domain: Domain;
  sensitivity: Sensitivity;
};

export type MemoryEntity = { id: number; canonicalName: string; boxId: number; domain: Domain; sensitivity: Sensitivity };

type MemoryFact = {
  id: number;
  subjectEntityId: number;
  predicate: string;
  objectText: string;
  validFrom: string;
  validTo: string | null;
  status: FactStatus;
  sourceId: string;
  boxId: number;
  domain: Domain;
  sensitivity: Sensitivity;
};

type MemoryEdge = {
  id: number;
  fromEntityId: number;
  toEntityId: number;
  relation: string;
  status: FactStatus;
  reviewOrigin: ReviewOrigin;
  boxId: number;
  domain: Domain;
  sensitivity: Sensitivity;
};

export type MemoryHarnessState = {
  boxes: BoxRecord[];
  sources: MemorySource[];
  queue: MemoryQueueItem[];
  entities: MemoryEntity[];
  facts: MemoryFact[];
  edges: MemoryEdge[];
};

type MemoryBox = {
  id: number;
  slug: string;
  domain: Domain;
  sensitivity: Sensitivity;
  restricted: boolean;
  archived: boolean;
};
