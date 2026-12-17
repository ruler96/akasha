import type { GrantScope } from './boxes';
import { readableSourceStatement, sourceMediaStatement, type ReadableSourceRow, type SourceMediaRow } from './role-queries';
import type { SqlDatabase } from './sql-database';

export type SourcePage = Omit<ReadableSourceRow, 'text'> & {
  isSuperseded: boolean;
  media: SourceMediaRow[];
  text: string;
  offset: number;
  length: number;
  nextOffset: number | null;
};

export async function readSourcePage({
  database,
  scope,
  sourceId,
  offset,
  limit,
}: {
  database: SqlDatabase;
  scope: GrantScope;
  sourceId: string;
  offset: number;
  limit: number;
}): Promise<SourcePage | null> {
  const row = await database.first<ReadableSourceRow>(readableSourceStatement({ scope, sourceId }));
  if (row === null) return null;
  const media = await database.all<SourceMediaRow>(sourceMediaStatement({ sourceId }));
  const { text: storedText, ...source } = row;
  const fullText = storedText === null ? '' : storedText;
  const end = Math.min(offset + limit, fullText.length);
  const nextOffset = end < fullText.length ? end : null;
  return {
    ...source,
    isSuperseded: source.supersededBy !== null,
    media,
    text: fullText.slice(offset, end),
    offset,
    length: fullText.length,
    nextOffset,
  };
}
