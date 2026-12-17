export enum Command {
  Gold = 'gold',
  Search = 'search',
  TraceProxy = 'trace-proxy',
  Classify = 'classify',
}

export enum StrategyName {
  AllTokens = 'all_tokens',
  AnyToken = 'any_token',
  ProperNouns = 'proper_nouns',
}

export enum FailureCause {
  Query = 'QUERY',
  Index = 'INDEX',
  Rank = 'RANK',
  Reading = 'READING',
  NoTrace = 'NO_TRACE',
  NoGold = 'NO_GOLD',
}

export enum TraceHeader {
  Agent = 'x-agent',
  Question = 'x-question',
}

export enum ProxyRoute {
  Tools = '/tools',
}

export enum RestrictionGroup {
  Restricted = 'restricted',
  Unrestricted = 'unrestricted',
}

export enum ServerStrategy {
  AllTerms = 'all_terms',
  AnyTermPrefix = 'any_term_prefix',
}

export const RECALL_CUTOFFS = [1, 5, 10, 20];
export const SEARCH_LIMIT = 100;
export const SHOWN_RANK_CUTOFF = 10;
export const PASSING_SCORE = 2;
export const FUSION_CONSTANT = 60;
export const ANSWERED_ARM = 'akasha';
export const UNKNOWN_LABEL = 'unknown';
export const MILLISECONDS_PER_SECOND = 1000;
export const PERCENT_MULTIPLIER = 100;
export const SERVER_ERROR_STATUS = 502;
export const BAD_REQUEST_STATUS = 400;
export const OK_STATUS = 200;
export const LOOPBACK_ADDRESS = '127.0.0.1';
export const LOOPBACK_CLIENT_HEADER = 'cf-connecting-ip';
export const JSON_CONTENT_TYPE = 'application/json';
export const COMPACT_HEADER_SEPARATOR = ' · ';
export const COMPACT_FOOTER_PREFIX = '-- ';
export const JSON_INDENT = 2;
export const LINE_SEPARATOR = '\n';
export const FIRST_PAGE_OFFSET = 0;
export const STEM_LENGTH = 5;
