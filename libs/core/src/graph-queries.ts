import { boxVisibility, type GrantScope } from './boxes';
import {
  SEARCH_LINES_PER_SOURCE,
  SEARCH_SNIPPET_CLOSING,
  SEARCH_SNIPPET_ELLIPSIS,
  SEARCH_SNIPPET_OPENING,
  SEARCH_SNIPPET_TOKENS,
} from './constants';
import type { RelationKind } from './contract';
import { CommitmentStatus, EvidenceKind, FactStatus, SearchKind, TermMatch } from './graph-enums';
import { domainsAllowedFor, sensitivitiesAllowedFor } from './policy';
import type { SqlParameter, SqlStatement } from './sql-database';
export function placeholders({ values }: { values: SqlParameter[] }): string {
  return values.map(() => '?').join(', ');
}

export function scopeCondition({ scope, prefix }: { scope: GrantScope; prefix: string }): SqlStatement {
  const domains = domainsAllowedFor({ role: scope.role });
  const sensitivities = sensitivitiesAllowedFor({ role: scope.role });
  const visibility = boxVisibility({ scope, alias: 'visible_box.' });
  return {
    sql: `${prefix}domain IN (${placeholders({ values: domains })}) AND ${prefix}sensitivity IN (${placeholders({ values: sensitivities })})
      AND ${prefix}box_id IN (SELECT visible_box.id FROM boxes visible_box WHERE ${visibility.sql})`,
    params: [...domains, ...sensitivities, ...visibility.params],
  };
}

export function scopeClause({ scope, prefix }: { scope: GrantScope; prefix: string }): SqlStatement {
  const condition = scopeCondition({ scope, prefix });
  return { sql: ` AND ${condition.sql}`, params: condition.params };
}

export function entityNameStatement({ entityId, boxId }: { entityId: number; boxId: number }): SqlStatement {
  return {
    sql: 'SELECT name AS canonicalName FROM entity_names WHERE entity_id = ? AND box_id = ? ORDER BY id LIMIT 1',
    params: [entityId, boxId],
  };
}

export function mentionsStatement({ entityId, limit }: { entityId: number; limit: number }): SqlStatement {
  return {
    sql: `SELECT source_id AS sourceId, quote, domain, sensitivity FROM evidence_unified
      WHERE entity_id = ? AND kind = '${EvidenceKind.Mention}' ORDER BY id LIMIT ?`,
    params: [entityId, limit],
  };
}

export function sourcesWithDateStatement({ isoDate }: { isoDate: string }): SqlStatement {
  return {
    sql: `SELECT DISTINCT source_id AS sourceId FROM evidence_unified WHERE kind = '${EvidenceKind.Date}' AND iso_date = ?`,
    params: [isoDate],
  };
}

export function sourceDatesStatement({ sourceId }: { sourceId: string }): SqlStatement {
  return {
    sql: `SELECT quote, iso_date AS isoDate FROM evidence_unified WHERE source_id = ? AND kind = '${EvidenceKind.Date}' ORDER BY id`,
    params: [sourceId],
  };
}
