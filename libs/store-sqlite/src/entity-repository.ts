import {
  boxScopeOf,
  createEntityStatements,
  type EntityCandidate,
  type EntityRepository,
  type EntityScopeRecord,
  type SqlDatabase,
} from '@akasha/core';
import { mergeEntitiesStatements } from './graph-statements';
import { entitiesInScopeStatement, entityByAliasStatement } from './role-statements';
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
    createEntityOperation: ({ request, domain, sensitivity, boxId, originSourceId }) =>
      sqlWriteOperation({ statements: createEntityStatements({ request, domain, sensitivity, boxId, originSourceId }) }),
    mergeEntitiesOperation: (request) => sqlWriteOperation({ statements: mergeEntitiesStatements(request) }),
  };
}
