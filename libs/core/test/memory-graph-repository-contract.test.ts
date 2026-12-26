import { describe } from 'vitest';
import { runGraphRepositoryContract, type GraphInspector, type GraphSeed } from './contract/graph-repository-contract';
import { emptyMemoryGraphState, memoryGraphRepository } from '../src/memory-graph-repository';
import type { MemoryGraphState } from '../src/types/memory-graph-repository.types';
import { memoryUnitOfWork } from '../src/unit-of-work';
import { EnrichmentStatus, MergeOrigin, ReviewOrigin } from '../src/graph-enums';

const MEMORY_BOX_ID = 1;
const MEMORY_RESTRICTED_BOX_ID = 2;

function nextIdOf({ rows }: { rows: { id: number }[] }): number {
  return rows.reduce((largest, row) => Math.max(largest, row.id), 0) + 1;
}

function memorySeedOf({ state }: { state: MemoryGraphState }): GraphSeed {
  return {
    source: async ({ id }) => {
      state.sources.push({ id });
      state.queue.push({ sourceId: id, status: EnrichmentStatus.Pending });
    },
    entity: async ({ name, boxId, domain, sensitivity, originSourceId }) => {
      const id = nextIdOf({ rows: state.entities });
      state.entities.push({ id, canonicalName: name, boxId, domain, sensitivity, originSourceId });
      state.entityNames.push({ entityId: id, name, boxId });
      state.aliases.push({ entityId: id, alias: name, originSourceId });
      return id;
    },
    alias: async ({ entityId, alias, originSourceId }) => {
      state.aliases.push({ entityId, alias, originSourceId });
    },
    fact: async (request) => {
      const id = nextIdOf({ rows: state.facts });
      state.facts.push({
        id,
        subjectEntityId: request.subjectEntityId,
        predicate: request.predicate,
        objectText: request.objectText,
        validFrom: request.validFrom,
        validTo: null,
        supersededBy: null,
        status: request.status,
        sourceId: request.sourceId,
        boxId: request.boxId,
        domain: request.domain,
        sensitivity: request.sensitivity,
      });
      return id;
    },
    edge: async (request) => {
      const id = nextIdOf({ rows: state.edges });
      state.edges.push({
        id,
        fromEntityId: request.fromEntityId,
        toEntityId: request.toEntityId,
        relation: request.relation,
        label: request.label,
        validFrom: request.validFrom,
        status: request.status,
        reviewOrigin: ReviewOrigin.Owner,
        sourceId: request.sourceId,
        boxId: request.boxId,
        domain: request.domain,
        sensitivity: request.sensitivity,
      });
      return id;
    },
  };
}

function memoryInspectorOf({ state }: { state: MemoryGraphState }): GraphInspector {
  return {
    sources: async () => state.sources.map(({ id }) => ({ id })),
    queue: async () => state.queue.map(({ sourceId, status }) => ({ sourceId, status })),
    entities: async () => state.entities.map(({ id, canonicalName, originSourceId }) => ({ id, canonicalName, originSourceId })),
    aliases: async () => state.aliases.map(({ entityId, alias, originSourceId }) => ({ entityId, alias, originSourceId })),
    facts: async () => state.facts.map((fact) => ({ ...fact })),
    edges: async () => state.edges.map((edge) => ({ ...edge })),
    entityRedirects: async () =>
      state.identityLinks.map(({ entityAId, entityBId }) => ({
        fromEntityId: entityBId,
        toEntityId: entityAId,
        mergeOrigin: MergeOrigin.OwnerApproved,
      })),
    entityNames: async () => state.entityNames.map(({ entityId, name, boxId }) => ({ entityId, name, boxId })),
    evidence: async () => state.evidence.map((evidence) => ({ ...evidence })),
    commitments: async () => state.commitments.map((commitment) => ({ ...commitment })),
  };
}

describe('memoryGraphRepository', () => {
  runGraphRepositoryContract({
    createFixture: async () => {
      const state = emptyMemoryGraphState();
      return {
        repository: memoryGraphRepository({ state }),
        unitOfWork: memoryUnitOfWork(),
        seed: memorySeedOf({ state }),
        inspect: memoryInspectorOf({ state }),
        boxId: MEMORY_BOX_ID,
        restrictedBoxId: MEMORY_RESTRICTED_BOX_ID,
      };
    },
  });
});
