import type { BoxScope } from './types/boxes.types';
import type { SearchKind, TermMatch } from './graph-enums';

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
  injectionSuspected: boolean;
};

export type SearchHit = Pick<SearchRow, 'kind' | 'reference' | 'snippet' | 'position'>;

export type SearchSource = Pick<SearchRow, 'sourceId' | 'title' | 'box' | 'originalDate' | 'ingestedAt' | 'score'> & {
  injectionSuspected: boolean;
  hits: SearchHit[];
};

export type SourceSummary = Omit<SearchSource, 'hits'>;

export type PassagePositionRow = { sourceId: string; position: number };

export type LexicalQuery = {
  terms: string[];
  match: TermMatch;
  prefixMinLength?: number;
  kind?: SearchKind;
  sourceIds?: string[];
  boxScope: BoxScope;
  limit: number;
};

export type LexicalIndex = {
  searchRows: (query: LexicalQuery) => Promise<SearchRow[]>;
  passagePositions: ({ term, boxScope, limit }: { term: string; boxScope: BoxScope; limit: number }) => Promise<PassagePositionRow[]>;
  sourceSummaries: ({ sourceIds, boxScope }: { sourceIds: string[]; boxScope: BoxScope }) => Promise<SourceSummary[]>;
};
