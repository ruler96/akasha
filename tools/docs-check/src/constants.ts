import { resolve } from 'node:path';

export const REPOSITORY_ROOT = resolve(import.meta.dirname, '../../..');
export const CLI_BINARY = resolve(REPOSITORY_ROOT, 'tools/cli/dist/akasha.js');
export const CLI_HELP_FLAG = '--help';
export const CLI_USAGE_LINE_PATTERN = /usage: akasha (\S+)/g;
export const DECISION_RECORDS_DIRECTORY = 'docs/adr';
export const DECISION_RECORD_TEMPLATE_NAME = '_template.md';
export const DECISION_RECORD_INDEX_FILE = 'docs/adr/README.md';
export const FEATURES_DIRECTORY = 'docs/features';
export const FEATURES_INDEX_FILE = 'docs/features/README.md';
export const SERVER_ENVIRONMENT_FILE = 'apps/server/src/env.d.ts';
export const ARCHITECTURE_FILE = 'docs/architecture.md';
export const CONFIGURATION_HEADING = '## Configuration';
export const COMMAND_LINE_DOCUMENT = 'docs/cli.md';
export const WORKSPACE_DIRECTORIES = ['apps', 'libs', 'tools'];
export const PACKAGE_MANIFEST_NAME = 'package.json';
export const AGENTS_DOCUMENT = 'AGENTS.md';
export const CONFIGURATION_TABLE_ROW_PREFIX = '|';
export const SECTION_HEADING_PREFIX = '## ';
export const TEMPLATE_DIRECTORY_NAME = '_template';
export const SKIPPED_DIRECTORY_NAMES = ['node_modules', '.git', 'dist'];
export const MARKDOWN_EXTENSION = '.md';
const BYTES_PER_KIBIBYTE = 1024;
const BYTES_PER_MEBIBYTE = 1024 * 1024;
export const LOCALE = 'en-US';
export const MARKDOWN_FENCE = '```';
export const PLACEHOLDER_TARGET_MARKER = 'NNNN';
export const INLINE_CODE_PATTERN = /`[^`\n]*`/g;
export const ENVIRONMENT_NAME_PATTERN = /^\s+([A-Z][A-Z0-9_]*)\??:/gm;
export const DOCUMENTED_NAME_PATTERN = /`([A-Z][A-Z0-9_]*)`/g;
export const COMMAND_LINE_FLAG_PATTERN = /(--[a-z][a-z-]*)/g;
export const COMMAND_LINE_PREFIX = 'akasha ';
export const CLIENT_GUIDES_DIRECTORY = 'docs/clients';
export const TOOL_NAME_IN_CODE_PATTERN = /`([a-z]+(?:_[a-z]+)+)`/g;
export const OLD_REPOSITORY_SLUG = 'dhyegocalota/akasha';
export const OLD_REPOSITORY_SLUG_HISTORY_MARKER = 'formerly';
export const OLD_REPOSITORY_SLUG_DEFINITION_FILE = 'tools/docs-check/src/constants.ts';

export enum GeneratedBlock {
  Processors = 'processors',
  SignInRedirects = 'sign-in-redirects',
  Tools = 'tools',
  Limits = 'limits',
  ExportRecordKind = 'export-record-kinds',
  MediaJobStatus = 'media-job-statuses',
  CliUsage = 'cli-usage',
}

export enum LimitUnit {
  Characters = 'characters',
  Items = 'items',
  Kibibytes = 'KiB',
  Mebibytes = 'MiB',
}

export const UNIT_DIVISORS: Record<LimitUnit, number> = {
  [LimitUnit.Characters]: 1,
  [LimitUnit.Items]: 1,
  [LimitUnit.Kibibytes]: BYTES_PER_KIBIBYTE,
  [LimitUnit.Mebibytes]: BYTES_PER_MEBIBYTE,
};

export const REQUIRED_GENERATED_BLOCKS: { file: string; block: GeneratedBlock }[] = [
  { file: 'README.md', block: GeneratedBlock.Processors },
  { file: 'AGENTS.md', block: GeneratedBlock.Processors },
  { file: 'README.md', block: GeneratedBlock.SignInRedirects },
  { file: 'docs/connect-your-ai.md', block: GeneratedBlock.Tools },
  { file: 'docs/connect-your-ai.md', block: GeneratedBlock.ExportRecordKind },
  { file: 'docs/connect-your-ai.md', block: GeneratedBlock.MediaJobStatus },
  { file: 'docs/architecture.md', block: GeneratedBlock.Limits },
  { file: 'docs/cli.md', block: GeneratedBlock.CliUsage },
];
