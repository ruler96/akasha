import type { ReadableSourceRow, SourceMediaRow } from './role-queries.types';
import type { PassageSelection } from './source-passages.types';

export type SourcePart = {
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

export type ReadableSource = { source: SourceDetails; media: SourceMediaRow[]; fullText: string };
