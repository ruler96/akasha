import { execFileSync } from 'node:child_process';
import { CLI_BINARY, CLI_HELP_FLAG, CLI_USAGE_LINE_PATTERN } from './constants';

export function cliUsageText(): string {
  return execFileSync(process.execPath, [CLI_BINARY, CLI_HELP_FLAG], { encoding: 'utf8' }).trimEnd();
}

export function cliCommandsOf({ usage }: { usage: string }): string[] {
  return [...usage.matchAll(CLI_USAGE_LINE_PATTERN)].flatMap(([, command]) => (command === undefined ? [] : [command]));
}
