import type { BoxRecord } from './boxes';
import type { GrantScope } from './types/boxes.types';
import type { Domain, Sensitivity } from './contract';
import type { EntityCandidate } from './types/entity-pick.types';
import type { EntityRepository } from './entity-repository-port';
import type { EntityScopeRecord, CreateEntityRequest, MergeEntitiesRequest } from './types/entity-repository.types';
import { EntityKind, EntityRole } from './graph-enums';
import { isRowInScope } from './memory-box-visibility';
import { normalizeText } from './text';
import { memoryWriteOperationOf } from './unit-of-work';
import type { WriteOperation } from './types/unit-of-work.types';

type MemoryEntity = EntityCandidate & { canonicalName: string; originSourceId: string; role: EntityRole };

type MemoryAlias = {
  normalizedAlias: string;
  alias: string;
  entityId: number;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  originSourceId: string;
};

export type MemoryEntityRepository = EntityRepository & { entities: MemoryEntity[]; aliases: MemoryAlias[] };

type EntityState = { entities: MemoryEntity[]; aliases: MemoryAlias[]; lastEntityId: number };

export function memoryEntityRepository({ boxes }: { boxes: BoxRecord[] }): MemoryEntityRepository {
  const state: EntityState = { entities: [], aliases: [], lastEntityId: 0 };

  function operationOf({ apply }: { apply: () => void }): WriteOperation {
    let before: EntityState = state;
    return memoryWriteOperationOf({
      apply: () => {
        before = { entities: [...state.entities], aliases: [...state.aliases], lastEntityId: state.lastEntityId };
        apply();
      },
      revert: () => {
        state.entities = before.entities;
        state.aliases = before.aliases;
        state.lastEntityId = before.lastEntityId;
      },
    });
  }

  return {
    get entities() {
      return state.entities;
    },
    get aliases() {
      return state.aliases;
    },
    canonicalNameIn: async ({ entityId, boxId }) => {
      const entity = state.entities.find((candidate) => candidate.entityId === entityId && candidate.boxId === boxId);
      return entity === undefined ? null : entity.canonicalName;
    },
    entityScope: async ({ entityId }) => {
      const entity = state.entities.find((candidate) => candidate.entityId === entityId);
      if (entity === undefined) return null;
      const record: EntityScopeRecord = {
        canonicalName: entity.canonicalName,
        domain: entity.domain,
        sensitivity: entity.sensitivity,
        boxId: entity.boxId,
      };
      return record;
    },
    aliasCandidates: async ({ grant, normalizedAlias }) => {
      const entityIds = state.aliases
        .filter((alias) => alias.normalizedAlias === normalizedAlias && isRowInScope({ scope: grant, row: alias, boxes }))
        .map((alias) => alias.entityId);
      return state.entities
        .filter((entity) => entityIds.includes(entity.entityId) && isRowInScope({ scope: grant, row: entity, boxes }))
        .map(candidateOf);
    },
    visibleEntities: async ({ grant }) =>
      state.entities.filter((entity) => isRowInScope({ scope: grant, row: entity, boxes })).map(candidateOf),
    ownerEntity: async ({ boxId }) => {
      const owner = state.entities.find((entity) => entity.role === EntityRole.Owner && entity.boxId === boxId);
      return owner === undefined ? null : candidateOf(owner);
    },
    createEntityOperation: (request: CreateEntityRequest) =>
      operationOf({
        apply: () => {
          state.lastEntityId += 1;
          const entityId = state.lastEntityId;
          const { domain, sensitivity, boxId, originSourceId, role } = request;
          state.entities.push({
            entityId,
            name: request.request.name,
            canonicalName: request.request.name,
            kind: EntityKind.Person,
            domain,
            sensitivity,
            boxId,
            originSourceId,
            role,
          });
          [request.request.name, ...request.request.aliases].forEach((alias) => {
            const normalizedAlias = normalizeText({ text: alias });
            const isKnown = state.aliases.some((known) => known.normalizedAlias === normalizedAlias && known.entityId === entityId);
            if (!isKnown) state.aliases.push({ normalizedAlias, alias, entityId, domain, sensitivity, boxId, originSourceId });
          });
        },
      }),
    mergeEntitiesOperation: ({ fromEntityId, intoEntityId }: MergeEntitiesRequest) =>
      operationOf({
        apply: () => {
          const kept = state.aliases.filter((alias) => alias.entityId !== fromEntityId);
          const moved = state.aliases
            .filter((alias) => alias.entityId === fromEntityId)
            .filter((alias) => !kept.some((known) => known.entityId === intoEntityId && known.normalizedAlias === alias.normalizedAlias))
            .map((alias) => ({ ...alias, entityId: intoEntityId }));
          state.aliases = [...kept, ...moved];
          state.entities = state.entities.filter((entity) => entity.entityId !== fromEntityId);
        },
      }),
  };
}

function candidateOf(entity: MemoryEntity): EntityCandidate {
  return {
    entityId: entity.entityId,
    name: entity.name,
    kind: entity.kind,
    boxId: entity.boxId,
    domain: entity.domain,
    sensitivity: entity.sensitivity,
  };
}
