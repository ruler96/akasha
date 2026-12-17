export enum EnvironmentVariable {
  Url = 'AKASHA_URL',
  Token = 'AKASHA_TOKEN',
}

export enum Command {
  Export = 'export',
}

export enum ExportFileName {
  Manifest = 'manifest.json',
  Records = 'records.jsonl',
  EntitiesDirectory = 'entities',
}

export const MARKDOWN_EXTENSION = '.md';
export const FILE_MODE = 0o600;
export const DIRECTORY_MODE = 0o700;
export const EXPORT_PAGE_LIMIT = 100;
export const SHORT_IDENTIFIER_LENGTH = 8;
export const SLUG_MAX_LENGTH = 60;
export const ISO_DATE_LENGTH = 10;
export const TEMPORARY_DIRECTORY_PREFIX = '.akasha-export-';
export const MCP_ACCEPT_HEADER = 'application/json, text/event-stream';
export const EVENT_STREAM_TYPE = 'text/event-stream';
export const EVENT_DATA_PREFIX = 'data: ';
export const SLUG_SEPARATOR = '-';
export const NO_END_DATE_LABEL = 'present';
export const LINE_SEPARATOR = '\n';
export const USAGE = 'usage: akasha export --out <directory> [--force]';
