import { describe } from 'vitest';
import { DATABASE_FALSE, DATABASE_TRUE } from '../src/constants';
import { runHarnessReadModelContract, type HarnessSeed } from './contract/harness-read-model-contract';
import { EnrichmentStatus, ReviewOrigin } from '../src/graph-enums';
import { emptyMemoryHarnessState, memoryHarnessReadModel } from '../src/memory-harness-read-model';
import type { MemoryHarnessState } from '../src/types/memory-harness-read-model.types';

const ARCHIVED_AT = '2026-12-20T09:00:00.000Z';

function memorySeedOf({ state }: { state: MemoryHarnessState }): HarnessSeed {
  return {
    box: async (request) => {
      const id = state.boxes.length + 1;
      state.boxes.push({
        id,
        slug: request.slug,
        name: request.slug,
        description: null,
        domain: request.domain,
        sensitivity: request.sensitivity,
        restricted: request.restricted ? DATABASE_TRUE : DATABASE_FALSE,
        archivedAt: request.archived ? ARCHIVED_AT : null,
      });
      return id;
    },
    source: async (request) => {
      state.sources.push({ ...request });
      state.queue.push({
        sourceId: request.id,
        status: EnrichmentStatus.Pending,
        boxId: request.boxId,
        domain: request.domain,
        sensitivity: request.sensitivity,
      });
    },
    entity: async (request) => {
      const id = state.entities.length + 1;
      state.entities.push({
        id,
        canonicalName: request.name,
        boxId: request.boxId,
        domain: request.domain,
        sensitivity: request.sensitivity,
      });
      return id;
    },
    fact: async (request) => {
      const id = state.facts.length + 1;
      state.facts.push({
        id,
        subjectEntityId: request.subjectEntityId,
        predicate: request.predicate,
        objectText: request.objectText,
        validFrom: request.validFrom,
        validTo: null,
        status: request.status,
        sourceId: request.sourceId,
        boxId: request.boxId,
        domain: request.domain,
        sensitivity: request.sensitivity,
      });
    },
    edge: async (request) => {
      const id = state.edges.length + 1;
      state.edges.push({
        id,
        fromEntityId: request.fromEntityId,
        toEntityId: request.toEntityId,
        relation: request.relation,
        status: request.status,
        reviewOrigin: ReviewOrigin.Owner,
        boxId: request.boxId,
        domain: request.domain,
        sensitivity: request.sensitivity,
      });
    },
  };
}

describe('memoryHarnessReadModel', () => {
  runHarnessReadModelContract({
    createFixture: async () => {
      const state = emptyMemoryHarnessState();
      return { readModel: memoryHarnessReadModel({ state }), seed: memorySeedOf({ state }) };
    },
  });
});
