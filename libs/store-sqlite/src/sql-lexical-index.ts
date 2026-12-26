import {
  DATABASE_TRUE,
  FTS_PREFIX_MARK,
  SEARCH_LINES_PER_SOURCE,
  SEARCH_SNIPPET_CLOSING,
  SEARCH_SNIPPET_ELLIPSIS,
  SEARCH_SNIPPET_OPENING,
  SEARCH_SNIPPET_TOKENS,
  SearchKind,
  TermMatch,
  type BoxScope,
  type LexicalIndex,
  type LexicalQuery,
  type PassagePositionRow,
  type SourceSummary,
} from '@akasha/core';
import { jsonInSql } from './json-in-sql';
import { rowScopeClauseSql } from './box-scope-sql';
import type { SqlDatabase } from './sql-database-port';
import type { SqlParameter, SqlStatement } from './types/sql-database.types';
import type { StoredSearchRow } from './types/sql-lexical-index.types';

const TERM_QUOTE = '"';

function quoteFtsTerms({ terms, match, prefixMinLength }: { terms: string[]; match: TermMatch; prefixMinLength?: number }): string {
  return terms
    .map((term) => {
      const quoted = `${TERM_QUOTE}${term}${TERM_QUOTE}`;
      const isPrefix = prefixMinLength !== undefined && term.length >= prefixMinLength;
      return isPrefix ? `${quoted}${FTS_PREFIX_MARK}` : quoted;
    })
    .join(` ${match} `);
}

function searchStatement({ terms, match, prefixMinLength, kind, sourceIds, boxScope, limit }: LexicalQuery): SqlStatement {
  if (terms.length === 0) throw new Error('Search without terms');
  const kindFilter = kind === undefined ? { sql: '', params: [] } : { sql: ' AND si.kind = ?', params: [kind] };
  const sourceCondition = sourceIds === undefined ? null : jsonInSql({ column: 'si.source_id', values: sourceIds });
  const sourceFilter: { sql: string; params: SqlParameter[] } =
    sourceCondition === null ? { sql: '', params: [] } : { sql: ` AND ${sourceCondition.sql}`, params: sourceCondition.params };
  const scopeFilter = rowScopeClauseSql({ boxScope, prefix: 'si.' });
  return {
    sql: `WITH matched AS (
        SELECT si.kind AS kind, si.reference AS reference, si.source_id AS sourceId,
          snippet(search_index, 0, ?, ?, ?, ?) AS snippet, ev.span_start AS position, si.rank AS score
        FROM search_index si LEFT JOIN evidence_unified ev ON si.kind = '${SearchKind.Excerpt}' AND ev.id = CAST(si.reference AS INTEGER)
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

function passagePositionsStatement({ term, boxScope, limit }: { term: string; boxScope: BoxScope; limit: number }): SqlStatement {
  const scopeFilter = rowScopeClauseSql({ boxScope, prefix: 'si.' });
  return {
    sql: `SELECT si.source_id AS sourceId, ev.span_start AS position
      FROM search_index si JOIN evidence_unified ev ON ev.id = CAST(si.reference AS INTEGER)
      WHERE search_index MATCH ? AND si.kind = '${SearchKind.Excerpt}'${scopeFilter.sql} LIMIT ?`,
    params: [quoteFtsTerms({ terms: [term], match: TermMatch.All }), ...scopeFilter.params, limit],
  };
}

function sourceSummariesStatement({ sourceIds, boxScope }: { sourceIds: string[]; boxScope: BoxScope }): SqlStatement {
  const visibility = rowScopeClauseSql({ boxScope, prefix: 's.' });
  return {
    sql: `SELECT s.id AS sourceId, s.title AS title, b.slug AS box, s.original_date AS originalDate, s.ingested_at AS ingestedAt
      FROM sources s JOIN boxes b ON b.id = s.box_id WHERE s.id IN (SELECT value FROM json_each(?))${visibility.sql}`,
    params: [JSON.stringify(sourceIds), ...visibility.params],
  };
}

export function sqlLexicalIndex({ database }: { database: SqlDatabase }): LexicalIndex {
  return {
    searchRows: async (query) => {
      const rows = await database.all<StoredSearchRow>(searchStatement(query));
      return rows.map((row) => ({ ...row, injectionSuspected: row.injectionSuspected === DATABASE_TRUE }));
    },
    passagePositions: ({ term, boxScope, limit }) => database.all<PassagePositionRow>(passagePositionsStatement({ term, boxScope, limit })),
    sourceSummaries: ({ sourceIds, boxScope }) => database.all<SourceSummary>(sourceSummariesStatement({ sourceIds, boxScope })),
  };
}
