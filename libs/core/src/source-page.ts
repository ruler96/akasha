import type { GrantScope } from './boxes';
import { readableSourceStatement, sourceMediaStatement, type ReadableSourceRow, type SourceMediaRow } from './role-queries';
import type { SqlDatabase } from './sql-database';
import type { PassageSelection } from './source-passages';

export type SourcePage = Omit<ReadableSourceRow, 'text'> & {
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
  return { ...source, media, text: fullText.slice(offset, end), offset, length: fullText.length, nextOffset };
}

export type SourcePassages = Omit<ReadableSourceRow, 'text'> & {
  media: SourceMediaRow[];
  terms: string[];
  length: number;
} & PassageSelection;

export type SourceReading = Pick<SourcePassages, 'sourceId' | 'title' | 'box' | 'originalDate' | 'ingestedAt' | 'supersededBy' | 'length'> &
  PassageSelection;

export type SourceReadingEntry = { sourceId: string; reading: SourceReading | null };

export function readSourcePassages(input: {
  database: SqlDatabase;
  scope: GrantScope;
  sourceId: string;
  terms: string[];
  budgetBytes: number;
}): Promise<SourcePassages | null> {
  return Promise.reject(new Error(`readSourcePassages is not implemented: ${input.sourceId}`));
}

export function readSourcesPassages(input: {
  database: SqlDatabase;
  scope: GrantScope;
  sourceIds: string[];
  terms: string[];
}): Promise<SourceReadingEntry[]> {
  return Promise.reject(new Error(`readSourcesPassages is not implemented: ${input.sourceIds.join()}`));
}
