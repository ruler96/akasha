import type { GrantScope } from './boxes';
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
  scope: GrantScope;
  limit: number;
};

export type LexicalIndex = {
  searchRows: (query: LexicalQuery) => Promise<SearchRow[]>;
  passagePositions: ({ term, scope, limit }: { term: string; scope: GrantScope; limit: number }) => Promise<PassagePositionRow[]>;
  sourceSummaries: ({ sourceIds, scope }: { sourceIds: string[]; scope: GrantScope }) => Promise<SourceSummary[]>;
};
