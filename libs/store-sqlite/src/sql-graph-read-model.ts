import type {
  EdgeAccessRow,
  EdgeRow,
  EdgesBetweenQuery,
  GraphReadModel,
  IdentityLinkRow,
  NeighborEdgesQuery,
  PathQuery,
  PathRow,
  SqlDatabase,
} from '@akasha/core';
import {
  edgeByIdStatement,
  edgesBetweenStatement,
  edgesByIdsStatement,
  identityLinksOfStatement,
  neighborEdgesStatement,
  pathsStatement,
} from './graph-read-statements';

export function sqlGraphReadModel({ database }: { database: SqlDatabase }): GraphReadModel {
  return {
    reachedPath: (query: PathQuery) => database.first<PathRow>(pathsStatement(query)),
    neighborEdges: (query: NeighborEdgesQuery) => database.all<EdgeRow>(neighborEdgesStatement(query)),
    edgesBetween: (query: EdgesBetweenQuery) => database.all<EdgeRow>(edgesBetweenStatement(query)),
    edgesByIds: (query) => database.all<EdgeRow>(edgesByIdsStatement(query)),
    edgeAccess: (query) => database.first<EdgeAccessRow>(edgeByIdStatement({ edgeId: query.edgeId, boxScope: query.boxScope })),
    identityLinksOf: (query) => database.all<IdentityLinkRow>(identityLinksOfStatement(query)),
  };
}
