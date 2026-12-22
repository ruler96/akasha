import {
  edgesBetweenStatement,
  neighborEdgesStatement,
  readableSourceStatement,
  roleCurrentFactsStatement,
  roleFactStatement,
  roleOpenCommitmentsStatement,
  rolePendingStatement,
  roleQueueItemStatement,
  roleQueuedSourcesStatement,
  roleRecentSourcesStatement,
  roleSourceStatement,
  roleTimelineStatement,
  sourceMediaStatement,
  type ReadableSourceRow,
  type EdgeRow,
  type RoleCommitment,
  type RoleFact,
  type RoleFactDetail,
  type RoleQueueItem,
  type RoleQueuedSource,
  type RolePendingItem,
  type RoleReadModel,
  type RoleRecentSource,
  type RoleSource,
  type SourceMediaRow,
  type SqlDatabase,
} from '@akasha/core';

export function sqlRoleReadModel({ database }: { database: SqlDatabase }): RoleReadModel {
  return {
    neighborEdges: ({ scope, entityId, boxId, asOf, limit }) =>
      database.all<EdgeRow>(neighborEdgesStatement({ entityId, boxId, asOf, limit, scope })),
    edgesBetween: ({ scope, entityId, otherEntityId, boxId, limit }) =>
      database.all<EdgeRow>(edgesBetweenStatement({ entityId, otherEntityId, boxId, limit, scope })),
    timeline: ({ scope, entityId, limit }) => database.all<RoleFact>(roleTimelineStatement({ scope, entityId, limit })),
    currentFacts: ({ scope, entityId, limit }) => database.all<RoleFact>(roleCurrentFactsStatement({ scope, entityId, limit })),
    openCommitments: ({ scope, entityId, from, until, limit }) =>
      database.all<RoleCommitment>(roleOpenCommitmentsStatement({ scope, entityId, from, until, limit })),
    source: ({ scope, sourceId }) => database.first<RoleSource>(roleSourceStatement({ scope, sourceId })),
    fact: ({ scope, factId }) => database.first<RoleFactDetail>(roleFactStatement({ scope, factId })),
    pending: ({ scope, limit }) => database.all<RolePendingItem>(rolePendingStatement({ scope, limit })),
    queueItem: ({ scope, sourceId }) => database.first<RoleQueueItem>(roleQueueItemStatement({ scope, sourceId })),
    queuedSources: ({ scope, sourceIds, limit }) => database.all<RoleQueuedSource>(roleQueuedSourcesStatement({ scope, sourceIds, limit })),
    recentSources: ({ scope, boxId, limit }) => database.all<RoleRecentSource>(roleRecentSourcesStatement({ scope, boxId, limit })),
    readableSource: ({ scope, sourceId }) => database.first<ReadableSourceRow>(readableSourceStatement({ scope, sourceId })),
    sourceMedia: ({ sourceId }) => database.all<SourceMediaRow>(sourceMediaStatement({ sourceId })),
  };
}
