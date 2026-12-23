import { OutputTextKey, outputTextOf } from '@akasha/core';
import { Command, HELP_FLAG } from './constants';

const USAGE_KEY_BY_COMMAND: Record<Command, OutputTextKey> = {
  [Command.Export]: OutputTextKey.UsageExport,
  [Command.Import]: OutputTextKey.UsageImport,
  [Command.Login]: OutputTextKey.UsageLogin,
  [Command.Logout]: OutputTextKey.UsageLogout,
  [Command.Whoami]: OutputTextKey.UsageWhoami,
  [Command.Setup]: OutputTextKey.UsageSetup,
  [Command.Verify]: OutputTextKey.UsageVerify,
  [Command.Extraction]: OutputTextKey.UsageExtraction,
  [Command.Move]: OutputTextKey.UsageMove,
  [Command.Watch]: OutputTextKey.UsageWatch,
};

function isCommand(value: string | undefined): value is Command {
  return Object.values(Command).some((known) => known === value);
}

export function isHelpRequest({ argv }: { argv: string[] }): boolean {
  return argv.includes(HELP_FLAG);
}

export function usageOfCommand({ command, locale }: { command: string | undefined; locale: string }): string {
  const key = isCommand(command) ? USAGE_KEY_BY_COMMAND[command] : OutputTextKey.UsageOverview;
  return outputTextOf({ key, locale }).text;
}
