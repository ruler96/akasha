import {
  ChunkKind,
  DATABASE_FALSE,
  EnrichmentStatus,
  FactStatus,
  HIDDEN_OWNER_NAME,
  ReviewOrigin,
  type BoxScope,
  type SqlStatement,
} from '@akasha/core';
import { boxVisibilitySql, rowScopeClauseSql, boxScopeConditionSql } from './box-scope-sql';
import { edgeVisibilitySql } from './edge-visibility-sql';

export function roleRecentFactsStatement({ boxScope, limit }: { boxScope: BoxScope; limit: number }): SqlStatement {
  const filter = rowScopeClauseSql({ boxScope, prefix: 'f.' });
  const subjectScope = boxScopeConditionSql({ boxScope, prefix: 'e.' });
  return {
    sql: `SELECT f.id AS id, CASE WHEN ${subjectScope.sql} THEN e.canonical_name ELSE ? END AS subject, f.predicate AS predicate,
        f.object_text AS object, f.valid_from AS validFrom, f.domain AS domain, f.sensitivity AS sensitivity
      FROM facts f JOIN entities e ON e.id = f.subject_entity_id
      WHERE f.status = ? AND f.valid_to IS NULL${filter.sql}
      ORDER BY f.id DESC LIMIT ?`,
    params: [...subjectScope.params, HIDDEN_OWNER_NAME, FactStatus.Accepted, ...filter.params, limit],
  };
}

export function rolePendingCountStatement({ boxScope }: { boxScope: BoxScope }): SqlStatement {
  const filter = rowScopeClauseSql({ boxScope, prefix: 'q.' });
  return {
    sql: `SELECT COUNT(*) AS count FROM enrichment_queue q JOIN sources s ON s.id = q.source_id
      WHERE q.status = ? AND s.superseded_by IS NULL AND s.injection_suspected = ${DATABASE_FALSE}${filter.sql}`,
    params: [EnrichmentStatus.Pending, ...filter.params],
  };
}

export function roleProposedCountStatement({
  boxScope,
  ignoredChunkKinds,
}: {
  boxScope: BoxScope;
  ignoredChunkKinds: ChunkKind[];
}): SqlStatement {
  const factFilter = rowScopeClauseSql({ boxScope, prefix: 'f.' });
  const edgeFilter = rowScopeClauseSql({ boxScope, prefix: 'g.' });
  const edgeVisibility = edgeVisibilitySql({ prefix: 'g.', ignoredChunkKinds });
  return {
    sql: `SELECT (SELECT COUNT(*) FROM facts f WHERE f.status = ?${factFilter.sql}) AS facts,
        (SELECT COUNT(*) FROM edges g WHERE g.status = ?${edgeFilter.sql}${edgeVisibility.sql}) AS relationships,
        (SELECT COUNT(*) FROM edges g WHERE g.status = ? AND g.review_origin = ?${edgeFilter.sql}${edgeVisibility.sql}) AS automaticRelationships`,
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
        (SELECT COUNT(*) FROM facts f WHERE f.box_id = b.id) AS facts,
        (SELECT COUNT(*) FROM entities e WHERE e.box_id = b.id) AS entities
      FROM boxes b WHERE ${visibility.sql} ORDER BY b.id`,
    params: visibility.params,
  };
}
