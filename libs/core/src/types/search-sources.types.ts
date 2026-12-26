import type { SearchStrategy } from '../graph-enums';
import type { SearchSource } from '../lexical-index-port';

export type SearchOutcome = { strategy: SearchStrategy; sources: SearchSource[] };
