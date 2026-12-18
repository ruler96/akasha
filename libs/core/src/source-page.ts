import type { GrantScope } from './boxes';
import { DATABASE_TRUE, READ_SOURCES_BUDGET_BYTES, SOURCE_PASSAGES_BUDGET_BYTES } from './constants';
import { readableSourceStatement, sourceMediaStatement, type ReadableSourceRow, type SourceMediaRow } from './role-queries';
import type { SqlDatabase } from './sql-database';
import { selectPassages, type PassageSelection } from './source-passages';

type SourceDetails = Omit<ReadableSourceRow, 'text' | 'injectionSuspected'> & { injectionSuspected: boolean };

type ReadableSource = { source: SourceDetails; media: SourceMediaRow[]; fullText: string };

export type SourcePage = SourceDetails & {
  media: SourceMediaRow[];
  text: string;
  offset: number;
  length: number;
  nextOffset: number | null;
};

export type SourcePassages = SourceDetails & { media: SourceMediaRow[]; terms: string[]; length: number } & PassageSelection;

export type SourceReading = Pick<
  SourcePassages,
  'sourceId' | 'title' | 'box' | 'originalDate' | 'ingestedAt' | 'supersededBy' | 'length' | 'injectionSuspected'
> &
  PassageSelection;

export type SourceReadingEntry = { sourceId: string; reading: SourceReading | null };

async function readableSource({
  database,
  scope,
  sourceId,
}: {
  database: SqlDatabase;
  scope: GrantScope;
  sourceId: string;
}): Promise<ReadableSource | null> {
  const row = await database.first<ReadableSourceRow>(readableSourceStatement({ scope, sourceId }));
  if (row === null) return null;
  const media = await database.all<SourceMediaRow>(sourceMediaStatement({ sourceId }));
  const { text: storedText, injectionSuspected, ...source } = row;
  const fullText = storedText === null ? '' : storedText;
  return { source: { ...source, injectionSuspected: injectionSuspected === DATABASE_TRUE }, media, fullText };
}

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
  const readable = await readableSource({ database, scope, sourceId });
  if (readable === null) return null;
  const { source, media, fullText } = readable;
  const end = Math.min(offset + limit, fullText.length);
  const nextOffset = end < fullText.length ? end : null;
  return { ...source, media, text: fullText.slice(offset, end), offset, length: fullText.length, nextOffset };
}

export async function readSourcePassages({
  database,
  scope,
  sourceId,
  terms,
  budgetBytes = SOURCE_PASSAGES_BUDGET_BYTES,
}: {
  database: SqlDatabase;
  scope: GrantScope;
  sourceId: string;
  terms: string[];
  budgetBytes?: number;
}): Promise<SourcePassages | null> {
  const readable = await readableSource({ database, scope, sourceId });
  if (readable === null) return null;
  const { source, media, fullText } = readable;
  return { ...source, media, terms, length: fullText.length, ...selectPassages({ text: fullText, terms, budgetBytes }) };
}

// NB ADR 0012: every id gets the same budget share, computed from the ids asked, so visibility is no oracle.
export async function readSourcesPassages({
  database,
  scope,
  sourceIds,
  terms,
}: {
  database: SqlDatabase;
  scope: GrantScope;
  sourceIds: string[];
  terms: string[];
}): Promise<SourceReadingEntry[]> {
  const distinctIds = [...new Set(sourceIds)];
  const budgetBytes = Math.min(SOURCE_PASSAGES_BUDGET_BYTES, Math.floor(READ_SOURCES_BUDGET_BYTES / distinctIds.length));
  return Promise.all(
    distinctIds.map(async (sourceId) => {
      const passages = await readSourcePassages({ database, scope, sourceId, terms, budgetBytes });
      if (passages === null) return { sourceId, reading: null };
      const {
        title,
        box,
        originalDate,
        ingestedAt,
        supersededBy,
        length,
        injectionSuspected,
        matchCount,
        passagesLeftOut,
        otherMatchOffsets,
      } = passages;
      return {
        sourceId,
        reading: {
          sourceId,
          title,
          box,
          originalDate,
          ingestedAt,
          supersededBy,
          length,
          injectionSuspected,
          matchCount,
          passages: passages.passages,
          passagesLeftOut,
          otherMatchOffsets,
        },
      };
    }),
  );
}
