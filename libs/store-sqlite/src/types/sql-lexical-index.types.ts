import { type SearchRow } from '@akasha/core';

export type StoredSearchRow = Omit<SearchRow, 'injectionSuspected'> & { injectionSuspected: number };
