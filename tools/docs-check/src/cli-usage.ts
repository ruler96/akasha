import { DEFAULT_LOCALE, OutputTextKey, outputTextOf } from '@akasha/core';
import { CLI_USAGE_LINE_PATTERN } from './constants';

export function cliUsageText(): string {
  return outputTextOf({ key: OutputTextKey.UsageOverview, locale: DEFAULT_LOCALE }).text;
}

export function cliCommandsOf({ usage }: { usage: string }): string[] {
  return [...usage.matchAll(CLI_USAGE_LINE_PATTERN)].flatMap(([, command]) => (command === undefined ? [] : [command]));
}
