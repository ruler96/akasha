import {
  CommitmentStatus,
  FactStatus,
  HIDDEN_OWNER_NAME,
  type BoxScope,
  type CurrentFactRule,
  type EnrichmentEligibility,
  type SourceEligibility,
  type OpenCommitmentStatuses,
  type TimelineFactStatuses,
  EntityRole,
} from '@akasha/core';
import type { SqlParameter, SqlStatement } from './types/sql-database.types';
import { rowScopeClauseSql, boxScopeConditionSql } from './box-scope-sql';
import { placeholders } from './graph-queries';
import { sourceEligibilitySql } from './enrichment-eligibility-sql';

const ROLE_FACT_COLUMNS = `f.id AS id, f.predicate AS predicate, f.object_text AS object, f.valid_from AS validFrom,
  f.valid_to AS validTo, f.status AS status, f.source_id AS sourceId, f.domain AS domain, f.sensitivity AS sensitivity`;

export function roleTimelineStatement({
  boxScope,
  entityId,
  factStatuses,
  limit,
}: {
  boxScope: BoxScope;
  entityId: number;
  factStatuses: TimelineFactStatuses;
  limit: number;
}): SqlStatement {
  const filter = rowScopeClauseSql({ boxScope, prefix: 'f.' });
  return {
    sql: `SELECT ${ROLE_FACT_COLUMNS} FROM facts_unified f
      WHERE f.subject_entity_id = ? AND f.status NOT IN (${placeholders({ values: factStatuses.excludedStatuses })})${filter.sql}
      ORDER BY f.valid_from, f.id LIMIT ?`,
    params: [entityId, ...factStatuses.excludedStatuses, ...filter.params, limit],
  };
}

export function roleCurrentFactsStatement({
  boxScope,
  entityId,
  rule,
  limit,
}: {
  boxScope: BoxScope;
  entityId: number;
  rule: CurrentFactRule;
  limit: number;
}): SqlStatement {
  const filter = rowScopeClauseSql({ boxScope, prefix: 'f.' });
  const openEndedFilter = rule.openEndedOnly ? ' AND f.valid_to IS NULL' : '';
  return {
    sql: `SELECT ${ROLE_FACT_COLUMNS} FROM facts_unified f
      WHERE f.subject_entity_id = ? AND f.status IN (${placeholders({ values: rule.statuses })})${openEndedFilter}${filter.sql}
      ORDER BY f.valid_from, f.id LIMIT ?`,
    params: [entityId, ...rule.statuses, ...filter.params, limit],
  };
}

export function roleOpenCommitmentsStatement({
  boxScope,
  entityId,
  from,
  until,
  commitmentStatuses,
  limit,
}: {
  boxScope: BoxScope;
  entityId: number | undefined;
  from: string;
  until: string;
  commitmentStatuses: OpenCommitmentStatuses;
  limit: number;
}): SqlStatement {
  const filter = rowScopeClauseSql({ boxScope, prefix: 'c.' });
  const ownerFilter: { sql: string; params: SqlParameter[] } =
    entityId === undefined ? { sql: '', params: [] } : { sql: ' AND c.owner_entity_id = ?', params: [entityId] };
  const ownerNameScope = boxScopeConditionSql({ boxScope, prefix: 'n.' });
  return {
    sql: `SELECT c.id AS id, COALESCE((SELECT n.name FROM entity_names n WHERE n.entity_id = c.owner_entity_id AND ${ownerNameScope.sql} ORDER BY n.id LIMIT 1), ?) AS owner,
        c.description AS description, c.due_date AS dueDate, c.status AS status, c.source_id AS sourceId, c.domain AS domain, c.sensitivity AS sensitivity
      FROM commitments_unified c
      WHERE c.status IN (${placeholders({ values: commitmentStatuses.statuses })}) AND c.due_date >= ? AND c.due_date <= ?${ownerFilter.sql}${filter.sql}
      ORDER BY c.due_date, c.id LIMIT ?`,
    params: [
      ...ownerNameScope.params,
      HIDDEN_OWNER_NAME,
      ...commitmentStatuses.statuses,
      from,
      until,
      ...ownerFilter.params,
      ...filter.params,
      limit,
    ],
  };
}

export function roleSourceStatement({ boxScope, sourceId }: { boxScope: BoxScope; sourceId: string }): SqlStatement {
  const filter = rowScopeClauseSql({ boxScope, prefix: 's.' });
  return {
    sql: `SELECT s.id AS id, s.media_type AS mediaType, s.domain AS domain, s.sensitivity AS sensitivity, s.box_id AS boxId
      FROM sources s WHERE s.id = ?${filter.sql}`,
    params: [sourceId, ...filter.params],
  };
}

export function readableSourceStatement({ boxScope, sourceId }: { boxScope: BoxScope; sourceId: string }): SqlStatement {
  const filter = rowScopeClauseSql({ boxScope, prefix: 's.' });
  const successorScope = boxScopeConditionSql({ boxScope, prefix: 'successor.' });
  return {
    sql: `SELECT s.id AS sourceId, s.title AS title, b.slug AS box, s.media_type AS mediaType, s.original_date AS originalDate,
        s.occurred_at AS occurredAt, s.ingested_at AS ingestedAt, s.url AS url, s.injection_suspected AS injectionSuspected,
        (SELECT successor.id FROM sources successor WHERE successor.id = s.superseded_by AND ${successorScope.sql}) AS supersededBy,
        s.part_of_source_id AS partOfSourceId, s.part_index AS partIndex, q.text AS text
      FROM sources s JOIN boxes b ON b.id = s.box_id LEFT JOIN enrichment_queue q ON q.source_id = s.id
      WHERE s.id = ?${filter.sql}`,
    params: [...successorScope.params, sourceId, ...filter.params],
  };
}

export function sourceMediaStatement({ sourceId }: { sourceId: string }): SqlStatement {
  return {
    sql: `SELECT m.sha256 AS sha256, m.mime AS mime, m.size AS size
      FROM source_media sm JOIN media m ON m.sha256 = sm.sha256 WHERE sm.source_id = ? ORDER BY m.sha256`,
    params: [sourceId],
  };
}

export function roleQueueItemStatement({ boxScope, sourceId }: { boxScope: BoxScope; sourceId: string }): SqlStatement {
  const filter = rowScopeClauseSql({ boxScope, prefix: 'q.' });
  return {
    sql: `SELECT q.source_id AS itemId, q.status AS status, q.domain AS domain, q.sensitivity AS sensitivity, q.box_id AS boxId
      FROM enrichment_queue q WHERE q.source_id = ?${filter.sql}`,
    params: [sourceId, ...filter.params],
  };
}

export function rolePendingStatement({
  boxScope,
  eligibility,
  limit,
}: {
  boxScope: BoxScope;
  eligibility: EnrichmentEligibility;
  limit: number;
}): SqlStatement {
  const filter = rowScopeClauseSql({ boxScope, prefix: 'q.' });
  return {
    sql: `SELECT q.source_id AS itemId, s.media_type AS mediaType, q.text AS text, q.queued_at AS queuedAt,
        q.domain AS domain, q.sensitivity AS sensitivity
      FROM enrichment_queue q JOIN sources s ON s.id = q.source_id
      WHERE q.status = ?${sourceEligibilitySql({ rule: eligibility.source, prefix: 's.' })}${filter.sql}
      ORDER BY q.queued_at, q.source_id LIMIT ?`,
    params: [eligibility.status, ...filter.params, limit],
  };
}

export function roleQueuedSourcesStatement({
  boxScope,
  sourceIds,
  eligibility,
  limit,
}: {
  boxScope: BoxScope;
  sourceIds: string[];
  eligibility: EnrichmentEligibility;
  limit: number;
}): SqlStatement {
  const filter = rowScopeClauseSql({ boxScope, prefix: 'q.' });
  return {
    sql: `SELECT q.source_id AS itemId FROM json_each(?) AS ids
      JOIN enrichment_queue q ON q.source_id = ids.value
      JOIN sources s ON s.id = q.source_id
      WHERE q.status = ?${sourceEligibilitySql({ rule: eligibility.source, prefix: 's.' })}${filter.sql}
      ORDER BY ids.key LIMIT ?`,
    params: [JSON.stringify(sourceIds), eligibility.status, ...filter.params, limit],
  };
}

export function roleRecentSourcesStatement({
  boxScope,
  boxId,
  sourceEligibility,
  limit,
}: {
  boxScope: BoxScope;
  boxId: number;
  sourceEligibility: SourceEligibility;
  limit: number;
}): SqlStatement {
  const filter = rowScopeClauseSql({ boxScope, prefix: 's.' });
  return {
    sql: `SELECT s.title AS title, s.occurred_at AS occurredAt, s.ingested_at AS ingestedAt FROM sources s
      WHERE s.box_id = ?${sourceEligibilitySql({ rule: sourceEligibility, prefix: 's.' })}${filter.sql}
      ORDER BY s.ingested_at DESC, s.id DESC LIMIT ?`,
    params: [boxId, ...filter.params, limit],
  };
}

export function roleFactStatement({ boxScope, factId }: { boxScope: BoxScope; factId: number }): SqlStatement {
  const filter = rowScopeClauseSql({ boxScope, prefix: 'f.' });
  return {
    sql: `SELECT ${ROLE_FACT_COLUMNS}, f.subject_entity_id AS entityId, f.superseded_by AS supersededBy, f.box_id AS boxId
      FROM facts_unified f WHERE f.id = ?${filter.sql}`,
    params: [factId, ...filter.params],
  };
}

export function entityByAliasStatement({ boxScope, normalizedAlias }: { boxScope: BoxScope; normalizedAlias: string }): SqlStatement {
  const aliasScope = rowScopeClauseSql({ boxScope, prefix: 'a.' });
  const nameScope = rowScopeClauseSql({ boxScope, prefix: 'n.' });
  return {
    sql: `SELECT a.entity_id AS entityId, MIN(n.name) AS name, MIN(n.kind) AS kind, n.domain AS domain, n.sensitivity AS sensitivity, n.box_id AS boxId
      FROM entity_aliases_unified a JOIN entity_names n ON n.entity_id = a.entity_id AND n.box_id = a.box_id
      WHERE a.normalized_alias = ?${aliasScope.sql}${nameScope.sql}
      GROUP BY a.entity_id, n.box_id`,
    params: [normalizedAlias, ...aliasScope.params, ...nameScope.params],
  };
}

export function entitiesInScopeStatement({ boxScope }: { boxScope: BoxScope }): SqlStatement {
  const filter = boxScopeConditionSql({ boxScope, prefix: 'n.' });
  return {
    sql: `SELECT n.entity_id AS entityId, n.name AS name, n.kind AS kind, n.domain AS domain, n.sensitivity AS sensitivity, n.box_id AS boxId
      FROM entity_names n WHERE ${filter.sql}`,
    params: filter.params,
  };
}

export function ownerEntityStatement({ boxId }: { boxId: number }): SqlStatement {
  return {
    sql: `SELECT n.entity_id AS entityId, n.name AS name, n.kind AS kind, n.domain AS domain, n.sensitivity AS sensitivity, n.box_id AS boxId
      FROM entity_names n WHERE n.role = ? AND n.box_id = ?`,
    params: [EntityRole.Owner, boxId],
  };
}
