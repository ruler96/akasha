import type { BoxRecord, BoxScope } from './boxes';
import { HIDDEN_OWNER_NAME } from './constants';
import type { Domain, Sensitivity } from './contract';
import { EnrichmentStatus, FactStatus, ReviewOrigin } from './graph-enums';
import type { BoxCount, HarnessReadModel, ProposedCounts, RecentFact } from './harness-read-model';
import { isRowInBoxScope } from './memory-box-visibility';

type MemoryBox = {
  id: number;
  slug: string;
  domain: Domain;
  sensitivity: Sensitivity;
  restricted: boolean;
  archived: boolean;
};

type MemorySource = {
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

type MemoryEntity = { id: number; canonicalName: string; boxId: number; domain: Domain; sensitivity: Sensitivity };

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

export function emptyMemoryHarnessState(): MemoryHarnessState {
  return { boxes: [], sources: [], queue: [], entities: [], facts: [], edges: [] };
}

function entityOf({ state, entityId }: { state: MemoryHarnessState; entityId: number }): MemoryEntity {
  const entity = state.entities.find((candidate) => candidate.id === entityId);
  if (entity === undefined) throw new Error(`Entity ${entityId} is missing`);
  return entity;
}

function sourceOf({ state, sourceId }: { state: MemoryHarnessState; sourceId: string }): MemorySource {
  const source = state.sources.find((candidate) => candidate.id === sourceId);
  if (source === undefined) throw new Error(`Source ${sourceId} is missing`);
  return source;
}

function countOf({ rows, boxId }: { rows: { boxId: number }[]; boxId: number }): number {
  return rows.filter((row) => row.boxId === boxId).length;
}

export function memoryHarnessReadModel({ state }: { state: MemoryHarnessState }): HarnessReadModel {
  return {
    recentFacts: async ({ boxScope, limit }) =>
      state.facts
        .filter(
          (fact) =>
            fact.status === FactStatus.Accepted && fact.validTo === null && isRowInBoxScope({ boxScope, boxes: state.boxes, row: fact }),
        )
        .sort((left, right) => right.id - left.id)
        .slice(0, limit)
        .map((fact): RecentFact => {
          const subject = entityOf({ state, entityId: fact.subjectEntityId });
          const isSubjectVisible = isRowInBoxScope({ boxScope, boxes: state.boxes, row: subject });
          return {
            subject: isSubjectVisible ? subject.canonicalName : HIDDEN_OWNER_NAME,
            predicate: fact.predicate,
            object: fact.objectText,
            validFrom: fact.validFrom,
          };
        }),
    boxCounts: async ({ boxScope }): Promise<BoxCount[]> =>
      state.boxes
        .filter((box) =>
          isRowInBoxScope({ boxScope, boxes: state.boxes, row: { boxId: box.id, domain: box.domain, sensitivity: box.sensitivity } }),
        )
        .map((box) => ({
          slug: box.slug,
          domain: box.domain,
          sensitivity: box.sensitivity,
          sources: countOf({ rows: state.sources, boxId: box.id }),
          facts: countOf({ rows: state.facts, boxId: box.id }),
          entities: countOf({ rows: state.entities, boxId: box.id }),
        })),
    pendingEnrichmentCount: async ({ boxScope }) =>
      state.queue.filter((item) => {
        if (item.status !== EnrichmentStatus.Pending || !isRowInBoxScope({ boxScope, boxes: state.boxes, row: item })) return false;
        const source = sourceOf({ state, sourceId: item.sourceId });
        return source.supersededBy === null && !source.injectionSuspected;
      }).length,
    proposedCounts: async ({ boxScope }): Promise<ProposedCounts> => ({
      facts: state.facts.filter(
        (fact) => fact.status === FactStatus.Proposed && isRowInBoxScope({ boxScope, boxes: state.boxes, row: fact }),
      ).length,
      relationships: state.edges.filter(
        (edge) => edge.status === FactStatus.Proposed && isRowInBoxScope({ boxScope, boxes: state.boxes, row: edge }),
      ).length,
      automaticRelationships: state.edges.filter(
        (edge) =>
          edge.status === FactStatus.Accepted &&
          edge.reviewOrigin === ReviewOrigin.Automatic &&
          isRowInBoxScope({ boxScope, boxes: state.boxes, row: edge }),
      ).length,
    }),
  };
}
