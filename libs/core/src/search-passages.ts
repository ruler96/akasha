import type { BoxScope } from './types/boxes.types';
import { SEARCH_PASSAGE_ROWS_PER_TERM, SEARCH_PASSAGE_SPAN_CHARACTERS } from './constants';
import { SearchKind } from './graph-enums';
import type { LexicalIndex, PassagePositionRow } from './lexical-index-port';

function isSpanCoveringEveryTerm({ positionsByTerm }: { positionsByTerm: number[][] }): boolean {
  return positionsByTerm
    .flat()
    .some((anchor) =>
      positionsByTerm.every((positions) =>
        positions.some((position) => position >= anchor && position <= anchor + SEARCH_PASSAGE_SPAN_CHARACTERS),
      ),
    );
}

function positionsBySourceId(rows: PassagePositionRow[]): Map<string, number[]> {
  return rows.reduce(
    (grouped, row) => grouped.set(row.sourceId, [...positionsOf({ positions: grouped, sourceId: row.sourceId }), row.position]),
    new Map<string, number[]>(),
  );
}

function positionsOf({ positions, sourceId }: { positions: Map<string, number[]>; sourceId: string }): number[] {
  const found = positions.get(sourceId);
  if (found === undefined) return [];
  return found;
}

// NB ADR 0012: passage matching reads the existing FTS rows under the same boxScope clause; no passage table.
export async function passageSourceIds({
  lexicalIndex,
  terms,
  kind,
  boxScope,
}: {
  lexicalIndex: LexicalIndex;
  terms: string[];
  kind?: SearchKind;
  boxScope: BoxScope;
}): Promise<string[]> {
  const distinctTerms = [...new Set(terms)];
  const isPassageSearch = distinctTerms.length > 1 && (kind === undefined || kind === SearchKind.Excerpt);
  if (!isPassageSearch) return [];
  const rowsByTerm = await Promise.all(
    distinctTerms.map((term) => lexicalIndex.passagePositions({ term, boxScope, limit: SEARCH_PASSAGE_ROWS_PER_TERM })),
  );
  const positionsBySource = rowsByTerm.map(positionsBySourceId);
  const candidateIds = [...new Set(rowsByTerm.flatMap((rows) => rows.map((row) => row.sourceId)))];
  return candidateIds.filter((sourceId) =>
    isSpanCoveringEveryTerm({ positionsByTerm: positionsBySource.map((positions) => positionsOf({ positions, sourceId })) }),
  );
}
