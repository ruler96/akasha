import type { GrantScope } from './boxes';
import { SEARCH_PASSAGE_ROWS_PER_TERM, SEARCH_PASSAGE_SPAN_CHARACTERS } from './constants';
import { SearchKind } from './graph-enums';
import { passagePositionsStatement, type PassagePositionRow } from './graph-queries';
import type { SqlDatabase } from './sql-database';

function isSpanCoveringEveryTerm({ positionsByTerm }: { positionsByTerm: number[][] }): boolean {
  return positionsByTerm
    .flat()
    .some((anchor) =>
      positionsByTerm.every((positions) =>
        positions.some((position) => position >= anchor && position <= anchor + SEARCH_PASSAGE_SPAN_CHARACTERS),
      ),
    );
}

// NB ADR 0012: passage matching reads the existing FTS rows under the same scope clause; no passage table.
export async function passageSourceIds({
  database,
  terms,
  kind,
  scope,
}: {
  database: SqlDatabase;
  terms: string[];
  kind?: SearchKind;
  scope: GrantScope;
}): Promise<string[]> {
  const distinctTerms = [...new Set(terms)];
  const isPassageSearch = distinctTerms.length > 1 && (kind === undefined || kind === SearchKind.Excerpt);
  if (!isPassageSearch) return [];
  const rowsByTerm = await Promise.all(
    distinctTerms.map((term) =>
      database.all<PassagePositionRow>(passagePositionsStatement({ term, scope, limit: SEARCH_PASSAGE_ROWS_PER_TERM })),
    ),
  );
  const candidateIds = [...new Set(rowsByTerm.flatMap((rows) => rows.map((row) => row.sourceId)))];
  return candidateIds.filter((sourceId) =>
    isSpanCoveringEveryTerm({
      positionsByTerm: rowsByTerm.map((rows) => rows.filter((row) => row.sourceId === sourceId).map((row) => row.position)),
    }),
  );
}
