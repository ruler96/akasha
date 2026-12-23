import {
  boxScopeOf,
  EntityRole,
  type EntityCandidate,
  type EntityRepository,
  type EntityScopeRecord,
  type SqlDatabase,
} from '@akasha/core';
import { createEntityStatements, mergeEntitiesStatements } from './graph-statements';
import { entitiesInScopeStatement, entityByAliasStatement, ownerEntityStatement } from './role-statements';
import { sqlWriteOperation } from './unit-of-work';

export function sqlEntityRepository({ database }: { database: SqlDatabase }): EntityRepository {
  return {
    entityScope: ({ entityId }) =>
      database.first<EntityScopeRecord>({
        sql: 'SELECT canonical_name AS canonicalName, domain, sensitivity, box_id AS boxId FROM entities WHERE id = ?',
        params: [entityId],
      }),
    aliasCandidates: ({ grant, normalizedAlias }) =>
      database.all<EntityCandidate>(entityByAliasStatement({ boxScope: boxScopeOf({ scope: grant }), normalizedAlias })),
    visibleEntities: ({ grant }) => database.all<EntityCandidate>(entitiesInScopeStatement({ boxScope: boxScopeOf({ scope: grant }) })),
    ownerEntity: ({ boxId }) => database.first<EntityCandidate>(ownerEntityStatement({ boxId })),
    createEntityOperation: ({ request, domain, sensitivity, boxId, originSourceId, role }) =>
      sqlWriteOperation({ statements: createEntityStatements({ request, domain, sensitivity, boxId, originSourceId, role }) }),
    mergeEntitiesOperation: (request) => sqlWriteOperation({ statements: mergeEntitiesStatements(request) }),
  };
}
