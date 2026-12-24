import {
  boxScopeOf,
  type AttachEntityNameRequest,
  type EntityAliasMatch,
  type GrantScope,
  type SqlDatabase,
  type SqlStatement,
  type UnifiedEntityName,
  type UnifiedEntityNames,
} from '@akasha/core';
import { boxScopeConditionSql } from './box-scope-sql';
import { mergeEntityStatements, unmergeEntityStatements } from './entity-merge-statements';
import { sqlWriteOperation } from './unit-of-work';

function attachEntityNameStatement({
  entityId,
  boxId,
  name,
  normalizedName,
  kind,
  domain,
  sensitivity,
  originSourceId,
  at,
}: AttachEntityNameRequest): SqlStatement {
  return {
    sql: `INSERT OR IGNORE INTO entity_names (entity_id, name, normalized_name, kind, origin_source_id, created_at, domain, sensitivity, box_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [entityId, name, normalizedName, kind, originSourceId, at, domain, sensitivity, boxId],
  };
}

const VISIBLE_NAMES_SELECT = `SELECT n.entity_id AS entityId, n.box_id AS boxId, b.slug AS boxSlug, n.name AS name, n.normalized_name AS normalizedName,
  n.kind AS kind, n.domain AS domain, n.sensitivity AS sensitivity, n.created_at AS createdAt,
  (SELECT COUNT(*) FROM evidence_unified ev WHERE ev.entity_id = n.entity_id AND ev.box_id = n.box_id) AS mentionCount
  FROM entity_names n JOIN boxes b ON b.id = n.box_id`;

export function sqlUnifiedEntityRepository({ database }: { database: SqlDatabase }): UnifiedEntityNames {
  return {
    visibleNamesByNormalizedName: ({
      grant,
      normalizedName,
    }: {
      grant: GrantScope;
      normalizedName: string;
    }): Promise<UnifiedEntityName[]> => {
      const filter = boxScopeConditionSql({ boxScope: boxScopeOf({ scope: grant }), prefix: 'n.' });
      return database.all<UnifiedEntityName>({
        sql: `${VISIBLE_NAMES_SELECT} WHERE n.normalized_name = ? AND ${filter.sql} ORDER BY n.entity_id, n.box_id`,
        params: [normalizedName, ...filter.params],
      });
    },
    visibleNamesOf: ({ grant, entityId }: { grant: GrantScope; entityId: number }): Promise<UnifiedEntityName[]> => {
      const filter = boxScopeConditionSql({ boxScope: boxScopeOf({ scope: grant }), prefix: 'n.' });
      return database.all<UnifiedEntityName>({
        sql: `${VISIBLE_NAMES_SELECT} WHERE n.entity_id = ? AND ${filter.sql} ORDER BY n.entity_id, n.box_id`,
        params: [entityId, ...filter.params],
      });
    },
    visibleAliasMatchesByNormalizedAlias: ({
      grant,
      normalizedAlias,
    }: {
      grant: GrantScope;
      normalizedAlias: string;
    }): Promise<EntityAliasMatch[]> => {
      const filter = boxScopeConditionSql({ boxScope: boxScopeOf({ scope: grant }), prefix: 'a.' });
      return database.all<EntityAliasMatch>({
        sql: `SELECT a.entity_id AS entityId, a.box_id AS boxId FROM entity_aliases_unified a
          WHERE a.normalized_alias = ? AND ${filter.sql} ORDER BY a.entity_id, a.box_id`,
        params: [normalizedAlias, ...filter.params],
      });
    },
    attachNameOperation: (request) => sqlWriteOperation({ statements: [attachEntityNameStatement(request)] }),
    mergeOperation: (request) => sqlWriteOperation({ statements: mergeEntityStatements(request) }),
    unmergeOperation: (request) => sqlWriteOperation({ statements: unmergeEntityStatements(request) }),
  };
}
