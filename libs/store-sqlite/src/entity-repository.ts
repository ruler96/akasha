import {
  createEntityStatements,
  entitiesInScopeStatement,
  entityByAliasStatement,
  mergeEntitiesStatements,
  type EntityCandidate,
  type EntityRepository,
  type SqlDatabase,
} from '@akasha/core';
import { sqlWriteOperation } from './unit-of-work';

export function sqlEntityRepository({ database }: { database: SqlDatabase }): EntityRepository {
  return {
    aliasCandidates: ({ grant, normalizedAlias }) =>
      database.all<EntityCandidate>(entityByAliasStatement({ scope: grant, normalizedAlias })),
    visibleEntities: ({ grant }) => database.all<EntityCandidate>(entitiesInScopeStatement({ scope: grant })),
    createEntityOperation: (request) => sqlWriteOperation({ statements: createEntityStatements(request) }),
    mergeEntitiesOperation: (request) => sqlWriteOperation({ statements: mergeEntitiesStatements(request) }),
  };
}
