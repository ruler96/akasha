import { cliUsageText } from './cli-usage';
import {
  ATTACH_MEDIA_MAX_ATTACHMENTS,
  DEFAULT_LOCALE,
  ExportRecordKind,
  IMPORT_BATCH_MAX_BYTES,
  IMPORT_BATCH_MAX_ITEMS,
  IMPORT_MEDIA_MAX_COUNT,
  MEDIA_AUDIO_MAX_BYTES,
  MEDIA_DOCUMENT_MAX_BYTES,
  MEDIA_IMAGE_MAX_BYTES,
  MEDIA_MAX_BYTES,
  MediaJobStatus,
  MOVE_SOURCES_MAX_COUNT,
  RESTORE_BATCH_MAX_RECORDS,
  STATEMENT_MAX_LENGTH,
  TEXT_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  Tool,
  VERIFIER_CHARACTER_LIMIT,
  VERIFY_SOURCES_MAX_COUNT,
} from '@akasha/core';
import { EXTERNAL_PROCESSOR_DISCLOSURES, ExternalProcessor, SIGN_IN_REDIRECT_HOSTS } from '@akasha/processors';
import { GeneratedBlock, LimitUnit, MARKDOWN_FENCE, UNIT_DIVISORS } from './constants';
import type { LimitRow } from './types/generated-blocks.types';

const LIMIT_ROWS: LimitRow[] = [
  { label: 'Characters in one remembered text', value: TEXT_MAX_LENGTH, unit: LimitUnit.Characters },
  { label: 'Characters of a text the source verifier reads', value: VERIFIER_CHARACTER_LIMIT, unit: LimitUnit.Characters },
  { label: 'Characters in a statement', value: STATEMENT_MAX_LENGTH, unit: LimitUnit.Characters },
  { label: 'Characters in a title', value: TITLE_MAX_LENGTH, unit: LimitUnit.Characters },
  { label: 'Items per import batch', value: IMPORT_BATCH_MAX_ITEMS, unit: LimitUnit.Items },
  { label: 'Size of one import batch', value: IMPORT_BATCH_MAX_BYTES, unit: LimitUnit.Kibibytes },
  { label: 'Media files per import', value: IMPORT_MEDIA_MAX_COUNT, unit: LimitUnit.Items },
  { label: 'Sources per `verify_sources` call', value: VERIFY_SOURCES_MAX_COUNT, unit: LimitUnit.Items },
  { label: 'Sources per `move_sources` call', value: MOVE_SOURCES_MAX_COUNT, unit: LimitUnit.Items },
  { label: 'Attachments per `attach_media` call', value: ATTACH_MEDIA_MAX_ATTACHMENTS, unit: LimitUnit.Items },
  { label: 'Records per `restore_records` batch', value: RESTORE_BATCH_MAX_RECORDS, unit: LimitUnit.Items },
  { label: 'Text media file', value: MEDIA_MAX_BYTES, unit: LimitUnit.Mebibytes },
  { label: 'Document media file', value: MEDIA_DOCUMENT_MAX_BYTES, unit: LimitUnit.Mebibytes },
  { label: 'Image media file', value: MEDIA_IMAGE_MAX_BYTES, unit: LimitUnit.Mebibytes },
  { label: 'Audio media file', value: MEDIA_AUDIO_MAX_BYTES, unit: LimitUnit.Mebibytes },
  { label: 'Any media file', value: MEDIA_MAX_BYTES, unit: LimitUnit.Mebibytes },
];

function processorLineOf({ processor }: { processor: ExternalProcessor }): string {
  const disclosure = EXTERNAL_PROCESSOR_DISCLOSURES[processor];
  return `- **${disclosure.name}** (${disclosure.where}): receives ${disclosure.receives}; ${disclosure.when}.`;
}

function limitRowOf({ row }: { row: LimitRow }): [string, string] {
  const displayed = (row.value / UNIT_DIVISORS[row.unit]).toLocaleString(DEFAULT_LOCALE);
  return [row.label, `${displayed} ${row.unit}`];
}

function twoColumnTableOf({ header, rows }: { header: [string, string]; rows: [string, string][] }): string {
  const widthOf = (column: 0 | 1): number => Math.max(...[header, ...rows].map((row) => row[column].length));
  const widths: [number, number] = [widthOf(0), widthOf(1)];
  const formatRow = ([first, second]: [string, string]): string => `| ${first.padEnd(widths[0])} | ${second.padEnd(widths[1])} |`;
  const dividerRow: [string, string] = ['-'.repeat(widths[0]), '-'.repeat(widths[1])];
  return [header, dividerRow, ...rows].map((row) => formatRow(row)).join('\n');
}

function codeListOf({ values }: { values: string[] }): string {
  return values.map((value) => `\`${value}\``).join(', ');
}

export function renderGeneratedBlock({ block }: { block: GeneratedBlock }): string {
  const renderers: Record<GeneratedBlock, () => string> = {
    [GeneratedBlock.Processors]: () =>
      Object.values(ExternalProcessor)
        .map((processor) => processorLineOf({ processor }))
        .join('\n'),
    [GeneratedBlock.SignInRedirects]: () => `Sign-in redirects allowed to: ${codeListOf({ values: SIGN_IN_REDIRECT_HOSTS })}.`,
    [GeneratedBlock.Tools]: () => `All ${Object.values(Tool).length} tools: ${codeListOf({ values: Object.values(Tool) })}.`,
    [GeneratedBlock.Limits]: () => twoColumnTableOf({ header: ['Limit', 'Value'], rows: LIMIT_ROWS.map((row) => limitRowOf({ row })) }),
    [GeneratedBlock.ExportRecordKind]: () => codeListOf({ values: Object.values(ExportRecordKind) }),
    [GeneratedBlock.MediaJobStatus]: () => codeListOf({ values: Object.values(MediaJobStatus) }),
    [GeneratedBlock.CliUsage]: () => `${MARKDOWN_FENCE}text\n${cliUsageText()}\n${MARKDOWN_FENCE}`,
  };
  return renderers[block]();
}
