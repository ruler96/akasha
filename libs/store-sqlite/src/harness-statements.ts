import {
  ChunkKind,
  FactStatus,
  HIDDEN_OWNER_NAME,
  ReviewOrigin,
  type BoxScope,
  type EnrichmentEligibility,
  type VisibleOriginPolicy,
} from '@akasha/core';
import { boxScopeConditionSql, boxVisibilitySql, rowScopeClauseSql } from './box-scope-sql';
import type { SqlStatement } from './types/sql-database.types';
import { edgeVisibilitySql } from './edge-visibility-sql';
import { sourceEligibilitySql } from './enrichment-eligibility-sql';

export function roleRecentFactsStatement({ boxScope, limit }: { boxScope: BoxScope; limit: number }): SqlStatement {
  const filter = rowScopeClauseSql({ boxScope, prefix: 'f.' });
  const subjectNameScope = boxScopeConditionSql({ boxScope, prefix: 'n.' });
  return {
    sql: `SELECT f.id AS id, COALESCE((SELECT n.name FROM entity_names n WHERE n.entity_id = f.subject_entity_id AND ${subjectNameScope.sql} ORDER BY n.id LIMIT 1), ?) AS subject,
        f.predicate AS predicate, f.object_text AS object, f.valid_from AS validFrom, f.domain AS domain, f.sensitivity AS sensitivity
      FROM facts_unified f
      WHERE f.status = ? AND f.valid_to IS NULL${filter.sql}
      ORDER BY f.id DESC LIMIT ?`,
    params: [...subjectNameScope.params, HIDDEN_OWNER_NAME, FactStatus.Accepted, ...filter.params, limit],
  };
}

export function rolePendingCountStatement({
  boxScope,
  eligibility,
}: {
  boxScope: BoxScope;
  eligibility: EnrichmentEligibility;
}): SqlStatement {
  const filter = rowScopeClauseSql({ boxScope, prefix: 'q.' });
  return {
    sql: `SELECT COUNT(*) AS count FROM enrichment_queue q JOIN sources s ON s.id = q.source_id
      WHERE q.status = ?${sourceEligibilitySql({ rule: eligibility.source, prefix: 's.' })}${filter.sql}`,
    params: [eligibility.status, ...filter.params],
  };
}

export function roleProposedCountStatement({
  boxScope,
  visibility,
}: {
  boxScope: BoxScope;
  visibility: VisibleOriginPolicy;
}): SqlStatement {
  const factFilter = rowScopeClauseSql({ boxScope, prefix: 'f.' });
  const edgeFilter = rowScopeClauseSql({ boxScope, prefix: 'g.' });
  const edgeVisibility = edgeVisibilitySql({ prefix: 'g.', visibility });
  return {
    sql: `SELECT (SELECT COUNT(*) FROM facts_unified f WHERE f.status = ?${factFilter.sql}) AS facts,
        (SELECT COUNT(*) FROM edges_unified g WHERE g.status = ?${edgeFilter.sql}${edgeVisibility.sql}) AS relationships,
        (SELECT COUNT(*) FROM edges_unified g WHERE g.status = ? AND g.review_origin = ?${edgeFilter.sql}${edgeVisibility.sql}) AS automaticRelationships`,
    params: [
      FactStatus.Proposed,
      ...factFilter.params,
      FactStatus.Proposed,
      ...edgeFilter.params,
      ...edgeVisibility.params,
      FactStatus.Accepted,
      ReviewOrigin.Automatic,
      ...edgeFilter.params,
      ...edgeVisibility.params,
    ],
  };
}

export function boxCountsStatement({ boxScope }: { boxScope: BoxScope }): SqlStatement {
  const visibility = boxVisibilitySql({ boxScope, alias: 'b.' });
  return {
    sql: `SELECT b.slug AS slug, b.domain AS domain, b.sensitivity AS sensitivity,
        (SELECT COUNT(*) FROM sources s WHERE s.box_id = b.id) AS sources,
        (SELECT COUNT(*) FROM facts_unified f WHERE f.box_id = b.id) AS facts,
        (SELECT COUNT(DISTINCT n.entity_id) FROM entity_names n WHERE n.box_id = b.id) AS entities
      FROM boxes b WHERE ${visibility.sql} ORDER BY b.id`,
    params: visibility.params,
  };
}
