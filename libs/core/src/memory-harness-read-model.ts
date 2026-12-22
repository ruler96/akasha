import type { GrantScope } from './boxes';
import { HIDDEN_OWNER_NAME } from './constants';
import { AgentRole, type Domain, type Sensitivity } from './contract';
import type { BoxCount, HarnessReadModel, ProposedCounts, RecentFact } from './harness-read-model';
import { EnrichmentStatus, FactStatus } from './graph-enums';
import { domainsAllowedFor, sensitivitiesAllowedFor } from './policy';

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
  boxId: number;
  domain: Domain;
  sensitivity: Sensitivity;
};

export type MemoryHarnessState = {
  boxes: MemoryBox[];
  sources: MemorySource[];
  queue: MemoryQueueItem[];
  entities: MemoryEntity[];
  facts: MemoryFact[];
  edges: MemoryEdge[];
};

type ScopedRow = { boxId: number; domain: Domain; sensitivity: Sensitivity };

export function emptyMemoryHarnessState(): MemoryHarnessState {
  return { boxes: [], sources: [], queue: [], entities: [], facts: [], edges: [] };
}

function isBoxVisible({ scope, box }: { scope: GrantScope; box: MemoryBox }): boolean {
  const isOwner = scope.role === AgentRole.Owner;
  const hidesRestricted = !isOwner && scope.allowedBoxes === null;
  const isGranted = scope.allowedBoxes === null || scope.allowedBoxes.includes(box.slug);
  return (
    domainsAllowedFor({ role: scope.role }).includes(box.domain) &&
    sensitivitiesAllowedFor({ role: scope.role }).includes(box.sensitivity) &&
    isGranted &&
    !(hidesRestricted && box.restricted) &&
    !(!isOwner && box.archived)
  );
}

function isRowVisible({ scope, state, row }: { scope: GrantScope; state: MemoryHarnessState; row: ScopedRow }): boolean {
  const isVisibleBox = state.boxes.some((box) => box.id === row.boxId && isBoxVisible({ scope, box }));
  return (
    domainsAllowedFor({ role: scope.role }).includes(row.domain) &&
    sensitivitiesAllowedFor({ role: scope.role }).includes(row.sensitivity) &&
    isVisibleBox
  );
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
    recentFacts: async ({ scope, limit }) =>
      state.facts
        .filter((fact) => fact.status === FactStatus.Accepted && fact.validTo === null && isRowVisible({ scope, state, row: fact }))
        .sort((left, right) => right.id - left.id)
        .slice(0, limit)
        .map((fact): RecentFact => {
          const subject = entityOf({ state, entityId: fact.subjectEntityId });
          const isSubjectVisible = isRowVisible({ scope, state, row: subject });
          return {
            subject: isSubjectVisible ? subject.canonicalName : HIDDEN_OWNER_NAME,
            predicate: fact.predicate,
            object: fact.objectText,
            validFrom: fact.validFrom,
          };
        }),
    boxCounts: async ({ scope }): Promise<BoxCount[]> =>
      state.boxes
        .filter((box) => isBoxVisible({ scope, box }))
        .map((box) => ({
          slug: box.slug,
          domain: box.domain,
          sensitivity: box.sensitivity,
          sources: countOf({ rows: state.sources, boxId: box.id }),
          facts: countOf({ rows: state.facts, boxId: box.id }),
          entities: countOf({ rows: state.entities, boxId: box.id }),
        })),
    pendingEnrichmentCount: async ({ scope }) =>
      state.queue.filter((item) => {
        if (item.status !== EnrichmentStatus.Pending || !isRowVisible({ scope, state, row: item })) return false;
        const source = sourceOf({ state, sourceId: item.sourceId });
        return source.supersededBy === null && !source.injectionSuspected;
      }).length,
    proposedCounts: async ({ scope }): Promise<ProposedCounts> => ({
      facts: state.facts.filter((fact) => fact.status === FactStatus.Proposed && isRowVisible({ scope, state, row: fact })).length,
      relationships: state.edges.filter((edge) => edge.status === FactStatus.Proposed && isRowVisible({ scope, state, row: edge })).length,
    }),
  };
}
