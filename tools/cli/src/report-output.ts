import { OutputTextKey, outputTemplateOf, outputTextOf } from '@akasha/core';

export function dryRunPrefixOf({ dryRun, locale }: { dryRun: boolean; locale: string }): string {
  if (!dryRun) return '';
  return outputTextOf({ key: OutputTextKey.DryRunPrefix, locale }).text;
}

export function writeReportOf({ lines, locale }: { lines: string[]; locale: string }): void {
  const note = outputTemplateOf({ key: OutputTextKey.FallbackNote, locale, values: { locale } });
  if (note.reason !== null) process.stdout.write(`${note.text}\n`);
  process.stdout.write(`${lines.join('\n')}\n`);
}
