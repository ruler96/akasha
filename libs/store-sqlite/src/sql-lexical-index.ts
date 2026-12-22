import {
  DATABASE_TRUE,
  FTS_PREFIX_MARK,
  scopeClause,
  SEARCH_LINES_PER_SOURCE,
  SEARCH_SNIPPET_CLOSING,
  SEARCH_SNIPPET_ELLIPSIS,
  SEARCH_SNIPPET_OPENING,
  SEARCH_SNIPPET_TOKENS,
  SearchKind,
  TermMatch,
  type GrantScope,
  type LexicalIndex,
  type LexicalQuery,
  type PassagePositionRow,
  type SearchRow,
  type SourceSummary,
  type SqlDatabase,
  type SqlParameter,
  type SqlStatement,
} from '@akasha/core';

type StoredSearchRow = Omit<SearchRow, 'injectionSuspected'> & { injectionSuspected: number };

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

function placeholdersOf({ values }: { values: SqlParameter[] }): string {
  return values.map(() => '?').join(', ');
}

function searchStatement({ terms, match, prefixMinLength, kind, sourceIds, scope, limit }: LexicalQuery): SqlStatement {
  if (terms.length === 0) throw new Error('Search without terms');
  const kindFilter = kind === undefined ? { sql: '', params: [] } : { sql: ' AND si.kind = ?', params: [kind] };
  const sourceFilter: { sql: string; params: SqlParameter[] } =
    sourceIds === undefined
      ? { sql: '', params: [] }
      : { sql: ` AND si.source_id IN (${placeholdersOf({ values: sourceIds })})`, params: sourceIds };
  const scopeFilter = scopeClause({ scope, prefix: 'si.' });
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

function passagePositionsStatement({ term, scope, limit }: { term: string; scope: GrantScope; limit: number }): SqlStatement {
  const scopeFilter = scopeClause({ scope, prefix: 'si.' });
  return {
    sql: `SELECT si.source_id AS sourceId, ev.span_start AS position
      FROM search_index si JOIN evidence ev ON ev.id = CAST(si.reference AS INTEGER)
      WHERE search_index MATCH ? AND si.kind = '${SearchKind.Excerpt}'${scopeFilter.sql} LIMIT ?`,
    params: [quoteFtsTerms({ terms: [term], match: TermMatch.All }), ...scopeFilter.params, limit],
  };
}

function sourceSummariesStatement({ sourceIds, scope }: { sourceIds: string[]; scope: GrantScope }): SqlStatement {
  const visibility = scopeClause({ scope, prefix: 's.' });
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
    passagePositions: ({ term, scope, limit }) => database.all<PassagePositionRow>(passagePositionsStatement({ term, scope, limit })),
    sourceSummaries: ({ sourceIds, scope }) => database.all<SourceSummary>(sourceSummariesStatement({ sourceIds, scope })),
  };
}
