import {
  HIDDEN_OWNER_NAME,
  type ReadableSourceRow,
  type RoleFact,
  type RoleFactDetail,
  type RoleQueueItem,
  type RoleQueuedSource,
  type RolePendingItem,
  type RoleReadModel,
  type RoleRecentSource,
  type RoleSource,
  type SourceMediaRow,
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
import type { SqlDatabase } from './sql-database-port';
import type { RoleCommitmentRow } from './types/role-read-model.types';

function ownerNameOf({ name }: { name: string | null }): string {
  if (name === null) return HIDDEN_OWNER_NAME;
  return name;
}

export function sqlRoleReadModel({ database }: { database: SqlDatabase }): RoleReadModel {
  return {
    timeline: ({ boxScope, entityId, factStatuses, limit }) =>
      database.all<RoleFact>(roleTimelineStatement({ boxScope, entityId, factStatuses, limit })),
    currentFacts: ({ boxScope, entityId, rule, limit }) =>
      database.all<RoleFact>(roleCurrentFactsStatement({ boxScope, entityId, rule, limit })),
    openCommitments: async ({ boxScope, entityId, from, until, commitmentStatuses, limit }) => {
      const rows = await database.all<RoleCommitmentRow>(
        roleOpenCommitmentsStatement({ boxScope, entityId, from, until, commitmentStatuses, limit }),
      );
      return rows.map((row) => ({ ...row, owner: ownerNameOf({ name: row.owner }) }));
    },
    source: ({ boxScope, sourceId }) => database.first<RoleSource>(roleSourceStatement({ boxScope, sourceId })),
    fact: ({ boxScope, factId }) => database.first<RoleFactDetail>(roleFactStatement({ boxScope, factId })),
    pending: ({ boxScope, eligibility, limit }) => database.all<RolePendingItem>(rolePendingStatement({ boxScope, eligibility, limit })),
    queueItem: ({ boxScope, sourceId }) => database.first<RoleQueueItem>(roleQueueItemStatement({ boxScope, sourceId })),
    queuedSources: ({ boxScope, sourceIds, eligibility, limit }) =>
      database.all<RoleQueuedSource>(roleQueuedSourcesStatement({ boxScope, sourceIds, eligibility, limit })),
    recentSources: ({ boxScope, boxId, sourceEligibility, limit }) =>
      database.all<RoleRecentSource>(roleRecentSourcesStatement({ boxScope, boxId, sourceEligibility, limit })),
    readableSource: ({ boxScope, sourceId }) => database.first<ReadableSourceRow>(readableSourceStatement({ boxScope, sourceId })),
    sourceMedia: ({ sourceId }) => database.all<SourceMediaRow>(sourceMediaStatement({ sourceId })),
  };
}
