import {
  boxScopeOf,
  HIDDEN_OWNER_NAME,
  type ReadableSourceRow,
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
import {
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
} from './role-statements';

type RoleCommitmentRow = Omit<RoleCommitment, 'owner'> & { owner: string | null };

function ownerNameOf({ name }: { name: string | null }): string {
  if (name === null) return HIDDEN_OWNER_NAME;
  return name;
}

export function sqlRoleReadModel({ database }: { database: SqlDatabase }): RoleReadModel {
  return {
    timeline: ({ scope, entityId, limit }) =>
      database.all<RoleFact>(roleTimelineStatement({ boxScope: boxScopeOf({ scope }), entityId, limit })),
    currentFacts: ({ scope, entityId, limit }) =>
      database.all<RoleFact>(roleCurrentFactsStatement({ boxScope: boxScopeOf({ scope }), entityId, limit })),
    openCommitments: async ({ scope, entityId, from, until, limit }) => {
      const rows = await database.all<RoleCommitmentRow>(
        roleOpenCommitmentsStatement({ boxScope: boxScopeOf({ scope }), entityId, from, until, limit }),
      );
      return rows.map((row) => ({ ...row, owner: ownerNameOf({ name: row.owner }) }));
    },
    source: ({ scope, sourceId }) => database.first<RoleSource>(roleSourceStatement({ boxScope: boxScopeOf({ scope }), sourceId })),
    fact: ({ scope, factId }) => database.first<RoleFactDetail>(roleFactStatement({ boxScope: boxScopeOf({ scope }), factId })),
    pending: ({ scope, limit }) => database.all<RolePendingItem>(rolePendingStatement({ boxScope: boxScopeOf({ scope }), limit })),
    queueItem: ({ scope, sourceId }) =>
      database.first<RoleQueueItem>(roleQueueItemStatement({ boxScope: boxScopeOf({ scope }), sourceId })),
    queuedSources: ({ scope, sourceIds, limit }) =>
      database.all<RoleQueuedSource>(roleQueuedSourcesStatement({ boxScope: boxScopeOf({ scope }), sourceIds, limit })),
    recentSources: ({ scope, boxId, limit }) =>
      database.all<RoleRecentSource>(roleRecentSourcesStatement({ boxScope: boxScopeOf({ scope }), boxId, limit })),
    readableSource: ({ scope, sourceId }) =>
      database.first<ReadableSourceRow>(readableSourceStatement({ boxScope: boxScopeOf({ scope }), sourceId })),
    sourceMedia: ({ sourceId }) => database.all<SourceMediaRow>(sourceMediaStatement({ sourceId })),
  };
}
