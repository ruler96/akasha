import { boxVisibility, type GrantScope } from './boxes';
import {
  SEARCH_LINES_PER_SOURCE,
  SEARCH_SNIPPET_CLOSING,
  SEARCH_SNIPPET_ELLIPSIS,
  SEARCH_SNIPPET_OPENING,
  SEARCH_SNIPPET_TOKENS,
} from './constants';
import { SearchKind, TermMatch } from './graph-enums';
import { domainsAllowedFor, sensitivitiesAllowedFor } from './policy';
import type { SqlParameter, SqlStatement } from './sql-database';
import { quoteFtsTerms } from './text';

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

export type SearchRow = {
  kind: SearchKind;
  reference: string | number;
  sourceId: string;
  snippet: string;
  position: number | null;
  score: number;
  title: string;
  box: string;
  originalDate: string | null;
  ingestedAt: string;
  injectionSuspected: number;
};

export function searchStatement({
  terms,
  match,
  prefixMinLength,
  kind,
  sourceIds,
  scope,
  limit,
}: {
  terms: string[];
  match: TermMatch;
  prefixMinLength?: number;
  kind?: SearchKind;
  sourceIds?: string[];
  scope?: GrantScope;
  limit: number;
}): SqlStatement {
  if (terms.length === 0) throw new Error('Search without terms');
  const kindFilter = kind === undefined ? { sql: '', params: [] } : { sql: ' AND si.kind = ?', params: [kind] };
  const sourceFilter: { sql: string; params: SqlParameter[] } =
    sourceIds === undefined
      ? { sql: '', params: [] }
      : { sql: ` AND si.source_id IN (${placeholders({ values: sourceIds })})`, params: sourceIds };
  const scopeFilter = scope === undefined ? { sql: '', params: [] } : scopeClause({ scope, prefix: 'si.' });
  return {
    sql: `WITH matched AS (
        SELECT si.kind AS kind, si.reference AS reference, si.source_id AS sourceId,
          snippet(search_index, 0, ?, ?, ?, ?) AS snippet, ev.span_start AS position, si.rank AS score
        FROM search_index si LEFT JOIN evidence ev ON si.kind = '${SearchKind.Excerpt}' AND ev.id = CAST(si.reference AS INTEGER)
        WHERE search_index MATCH ?${kindFilter.sql}${sourceFilter.sql}${scopeFilter.sql}
      ), ranked AS (
        SELECT *, ROW_NUMBER() OVER (PARTITION BY sourceId ORDER BY score) AS lineRank,
          MIN(score) OVER (PARTITION BY sourceId) AS sourceScore FROM matched
      ), ordered AS (
        SELECT *, DENSE_RANK() OVER (ORDER BY sourceScore, sourceId) AS sourceRank FROM ranked
      )
      SELECT o.kind AS kind, o.reference AS reference, o.sourceId AS sourceId, o.snippet AS snippet, o.position AS position,
        -o.sourceScore AS score, s.title AS title, b.slug AS box, s.original_date AS originalDate, s.ingested_at AS ingestedAt,
        s.injection_suspected AS injectionSuspected
      FROM ordered o JOIN sources s ON s.id = o.sourceId JOIN boxes b ON b.id = s.box_id
      WHERE o.lineRank <= ? AND o.sourceRank <= ? ORDER BY o.sourceRank, o.lineRank`,
    params: [
      SEARCH_SNIPPET_OPENING,
      SEARCH_SNIPPET_CLOSING,
      SEARCH_SNIPPET_ELLIPSIS,
      SEARCH_SNIPPET_TOKENS,
      quoteFtsTerms({ terms, match, prefixMinLength }),
      ...kindFilter.params,
      ...sourceFilter.params,
      ...scopeFilter.params,
      SEARCH_LINES_PER_SOURCE,
      limit,
    ],
  };
}

export type PassagePositionRow = { sourceId: string; position: number };

export function passagePositionsStatement({ term, scope, limit }: { term: string; scope: GrantScope; limit: number }): SqlStatement {
  const scopeFilter = scopeClause({ scope, prefix: 'si.' });
  return {
    sql: `SELECT si.source_id AS sourceId, ev.span_start AS position
      FROM search_index si JOIN evidence ev ON ev.id = CAST(si.reference AS INTEGER)
      WHERE search_index MATCH ? AND si.kind = '${SearchKind.Excerpt}'${scopeFilter.sql} LIMIT ?`,
    params: [quoteFtsTerms({ terms: [term], match: TermMatch.All }), ...scopeFilter.params, limit],
  };
}

export function entityNameStatement({ entityId }: { entityId: number }): SqlStatement {
  return { sql: 'SELECT canonical_name AS canonicalName FROM entities WHERE id = ?', params: [entityId] };
}

export function entityScopeStatement({ entityId }: { entityId: number }): SqlStatement {
  return {
    sql: 'SELECT canonical_name AS canonicalName, domain, sensitivity, box_id AS boxId FROM entities WHERE id = ?',
    params: [entityId],
  };
}
