import type { GrantScope } from './boxes';
import type { EntityCandidate } from './entity-pick';
import type { createEntityStatements, mergeEntitiesStatements } from './graph-writes';
import type { WriteOperation } from './unit-of-work';

export type EntityRepository = {
  aliasCandidates({ grant, normalizedAlias }: { grant: GrantScope; normalizedAlias: string }): Promise<EntityCandidate[]>;
  visibleEntities({ grant }: { grant: GrantScope }): Promise<EntityCandidate[]>;
  createEntityOperation(request: Parameters<typeof createEntityStatements>[0]): WriteOperation;
  mergeEntitiesOperation(request: Parameters<typeof mergeEntitiesStatements>[0]): WriteOperation;
};
