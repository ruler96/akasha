import { boxScopeOf, type EntityCandidate, type EntityRepository, type EntityScopeRecord, type SqlDatabase } from '@akasha/core';
import { createEntityStatements } from './graph-statements';
import { ownerMergeStatements } from './entity-merge-statements';
import { entitiesInScopeStatement, entityByAliasStatement, ownerEntityStatement } from './role-statements';
import { sqlWriteOperation } from './unit-of-work';

export function sqlEntityRepository({ database }: { database: SqlDatabase }): EntityRepository {
  return {
    entityScope: ({ entityId }) =>
      database.first<EntityScopeRecord>({
        sql: 'SELECT name AS canonicalName, domain, sensitivity, box_id AS boxId FROM entity_names WHERE entity_id = ? ORDER BY id LIMIT 1',
        params: [entityId],
      }),
    aliasCandidates: ({ grant, normalizedAlias }) =>
      database.all<EntityCandidate>(entityByAliasStatement({ boxScope: boxScopeOf({ scope: grant }), normalizedAlias })),
    visibleEntities: ({ grant }) => database.all<EntityCandidate>(entitiesInScopeStatement({ boxScope: boxScopeOf({ scope: grant }) })),
    ownerEntity: ({ boxId }) => database.first<EntityCandidate>(ownerEntityStatement({ boxId })),
    createEntityOperation: ({ request, domain, sensitivity, boxId, originSourceId, at, mergeCandidates, role }) =>
      sqlWriteOperation({
        statements: createEntityStatements({ request, domain, sensitivity, boxId, originSourceId, at, mergeCandidates, role }),
      }),
    mergeEntitiesOperation: (request) => sqlWriteOperation({ statements: ownerMergeStatements(request) }),
  };
}
