import type { GrantScope } from './boxes';
import { DATABASE_TRUE, READ_SOURCES_BUDGET_BYTES, SOURCE_PASSAGES_BUDGET_BYTES } from './constants';
import type { RoleReadModel } from './role-read-model';
import type { ReadableSourceRow, SourceMediaRow } from './role-queries';
import type { SplitRepository } from './split-repository';
import { selectPassages, type PassageSelection } from './source-passages';

type SourcePart = {
  originalSourceId: string;
  index: number;
  count: number;
  previousSourceId: string | null;
  nextSourceId: string | null;
};

type SourceDetails = Omit<ReadableSourceRow, 'text' | 'injectionSuspected' | 'partOfSourceId' | 'partIndex'> & {
  injectionSuspected: boolean;
  part: SourcePart | null;
};

type ReadableSource = { source: SourceDetails; media: SourceMediaRow[]; fullText: string };

async function partOf({ splitRepository, row }: { splitRepository: SplitRepository; row: ReadableSourceRow }): Promise<SourcePart | null> {
  const { partOfSourceId, partIndex } = row;
  if (partOfSourceId === null || partIndex === null) return null;
  const siblings = await splitRepository.siblingsOf({ parentId: partOfSourceId });
  const previous = siblings.find((sibling) => sibling.partIndex === partIndex - 1);
  const next = siblings.find((sibling) => sibling.partIndex === partIndex + 1);
  return {
    originalSourceId: partOfSourceId,
    index: partIndex,
    count: siblings.length,
    previousSourceId: previous === undefined ? null : previous.sourceId,
    nextSourceId: next === undefined ? null : next.sourceId,
  };
}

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
  splitRepository,
  roleReadModel,
  scope,
  sourceId,
}: {
  splitRepository: SplitRepository;
  roleReadModel: RoleReadModel;
  scope: GrantScope;
  sourceId: string;
}): Promise<ReadableSource | null> {
  const row = await roleReadModel.readableSource({ scope, sourceId });
  if (row === null) return null;
  const media = await roleReadModel.sourceMedia({ sourceId });
  const { text: storedText, injectionSuspected, partOfSourceId, partIndex, ...source } = row;
  const fullText = storedText === null ? '' : storedText;
  const part = await partOf({ splitRepository, row });
  return { source: { ...source, injectionSuspected: injectionSuspected === DATABASE_TRUE, part }, media, fullText };
}

export async function readSourcePage({
  splitRepository,
  roleReadModel,
  scope,
  sourceId,
  offset,
  limit,
}: {
  splitRepository: SplitRepository;
  roleReadModel: RoleReadModel;
  scope: GrantScope;
  sourceId: string;
  offset: number;
  limit: number;
}): Promise<SourcePage | null> {
  const readable = await readableSource({ splitRepository, roleReadModel, scope, sourceId });
  if (readable === null) return null;
  const { source, media, fullText } = readable;
  const end = Math.min(offset + limit, fullText.length);
  const nextOffset = end < fullText.length ? end : null;
  return { ...source, media, text: fullText.slice(offset, end), offset, length: fullText.length, nextOffset };
}

export async function readSourcePassages({
  splitRepository,
  roleReadModel,
  scope,
  sourceId,
  terms,
  budgetBytes = SOURCE_PASSAGES_BUDGET_BYTES,
}: {
  splitRepository: SplitRepository;
  roleReadModel: RoleReadModel;
  scope: GrantScope;
  sourceId: string;
  terms: string[];
  budgetBytes?: number;
}): Promise<SourcePassages | null> {
  const readable = await readableSource({ splitRepository, roleReadModel, scope, sourceId });
  if (readable === null) return null;
  const { source, media, fullText } = readable;
  return { ...source, media, terms, length: fullText.length, ...selectPassages({ text: fullText, terms, budgetBytes }) };
}

// NB ADR 0012: every id gets the same budget share, computed from the ids asked, so visibility is no oracle.
export async function readSourcesPassages({
  splitRepository,
  roleReadModel,
  scope,
  sourceIds,
  terms,
}: {
  splitRepository: SplitRepository;
  roleReadModel: RoleReadModel;
  scope: GrantScope;
  sourceIds: string[];
  terms: string[];
}): Promise<SourceReadingEntry[]> {
  const distinctIds = [...new Set(sourceIds)];
  const budgetBytes = Math.min(SOURCE_PASSAGES_BUDGET_BYTES, Math.floor(READ_SOURCES_BUDGET_BYTES / distinctIds.length));
  return Promise.all(
    distinctIds.map(async (sourceId) => {
      const passages = await readSourcePassages({ splitRepository, roleReadModel, scope, sourceId, terms, budgetBytes });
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
