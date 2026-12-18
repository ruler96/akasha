import { boxVisibility, type GrantScope } from './boxes';
import { DATABASE_FALSE, HIDDEN_OWNER_NAME } from './constants';
import { EnrichmentStatus, FactStatus } from './graph-enums';
import { scopeClause, scopeCondition } from './graph-queries';
import type { SqlStatement } from './sql-database';

export function roleRecentFactsStatement({ scope, limit }: { scope: GrantScope; limit: number }): SqlStatement {
  const filter = scopeClause({ scope, prefix: 'f.' });
  const subjectScope = scopeCondition({ scope, prefix: 'e.' });
  return {
    sql: `SELECT f.id AS id, CASE WHEN ${subjectScope.sql} THEN e.canonical_name ELSE ? END AS subject, f.predicate AS predicate,
        f.object_text AS object, f.valid_from AS validFrom, f.domain AS domain, f.sensitivity AS sensitivity
      FROM facts f JOIN entities e ON e.id = f.subject_entity_id
      WHERE f.status = ? AND f.valid_to IS NULL${filter.sql}
      ORDER BY f.id DESC LIMIT ?`,
    params: [...subjectScope.params, HIDDEN_OWNER_NAME, FactStatus.Accepted, ...filter.params, limit],
  };
}

export function rolePendingCountStatement({ scope }: { scope: GrantScope }): SqlStatement {
  const filter = scopeClause({ scope, prefix: 'q.' });
  return {
    sql: `SELECT COUNT(*) AS count FROM enrichment_queue q JOIN sources s ON s.id = q.source_id
      WHERE q.status = ? AND s.superseded_by IS NULL AND s.injection_suspected = ${DATABASE_FALSE}${filter.sql}`,
    params: [EnrichmentStatus.Pending, ...filter.params],
  };
}

export function roleProposedCountStatement({ scope }: { scope: GrantScope }): SqlStatement {
  const factFilter = scopeClause({ scope, prefix: 'f.' });
  const edgeFilter = scopeClause({ scope, prefix: 'g.' });
  return {
    sql: `SELECT (SELECT COUNT(*) FROM facts f WHERE f.status = ?${factFilter.sql}) AS facts,
        (SELECT COUNT(*) FROM edges g WHERE g.status = ?${edgeFilter.sql}) AS relationships`,
    params: [FactStatus.Proposed, ...factFilter.params, FactStatus.Proposed, ...edgeFilter.params],
  };
}

export function boxCountsStatement({ scope }: { scope: GrantScope }): SqlStatement {
  const visibility = boxVisibility({ scope, alias: 'b.' });
  return {
    sql: `SELECT b.slug AS slug, b.domain AS domain, b.sensitivity AS sensitivity,
        (SELECT COUNT(*) FROM sources s WHERE s.box_id = b.id) AS sources,
        (SELECT COUNT(*) FROM facts f WHERE f.box_id = b.id) AS facts,
        (SELECT COUNT(*) FROM entities e WHERE e.box_id = b.id) AS entities
      FROM boxes b WHERE ${visibility.sql} ORDER BY b.id`,
    params: visibility.params,
  };
}
