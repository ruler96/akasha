import type { GrantScope } from './boxes';
import type { Domain, Sensitivity } from './contract';
import type { EntityCandidate } from './entity-pick';
import type { EntityRepository, EntityScopeRecord, CreateEntityRequest, MergeEntitiesRequest } from './entity-repository';
import { EntityKind } from './graph-enums';
import { domainsAllowedFor, sensitivitiesAllowedFor } from './policy';
import { normalizeText } from './text';
import { memoryWriteOperationOf, type WriteOperation } from './unit-of-work';

export type MemoryEntity = EntityCandidate & { canonicalName: string; originSourceId: string };

export type MemoryAlias = {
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

const UNRESTRICTED_GRANTS_ONLY_MESSAGE = 'The memory entity repository models unrestricted grants only';

function isVisible({ grant, placement }: { grant: GrantScope; placement: { domain: Domain; sensitivity: Sensitivity } }): boolean {
  if (grant.allowedBoxes !== null) throw new Error(UNRESTRICTED_GRANTS_ONLY_MESSAGE);
  return (
    domainsAllowedFor({ role: grant.role }).includes(placement.domain) &&
    sensitivitiesAllowedFor({ role: grant.role }).includes(placement.sensitivity)
  );
}

export function memoryEntityRepository(): MemoryEntityRepository {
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
        .filter((alias) => alias.normalizedAlias === normalizedAlias && isVisible({ grant, placement: alias }))
        .map((alias) => alias.entityId);
      return state.entities
        .filter((entity) => entityIds.includes(entity.entityId) && isVisible({ grant, placement: entity }))
        .map(candidateOf);
    },
    visibleEntities: async ({ grant }) => state.entities.filter((entity) => isVisible({ grant, placement: entity })).map(candidateOf),
    createEntityOperation: (request: CreateEntityRequest) =>
      operationOf({
        apply: () => {
          state.lastEntityId += 1;
          const entityId = state.lastEntityId;
          const { domain, sensitivity, boxId, originSourceId } = request;
          state.entities.push({
            entityId,
            name: request.request.name,
            canonicalName: request.request.name,
            kind: EntityKind.Person,
            domain,
            sensitivity,
            boxId,
            originSourceId,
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
