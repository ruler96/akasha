import {
  Command,
  EXPORT_USAGE,
  EXTRACTION_USAGE,
  HELP_FLAG,
  IMPORT_USAGE,
  LOGIN_USAGE,
  LOGOUT_USAGE,
  MOVE_USAGE,
  SETUP_USAGE,
  USAGE,
  VERIFY_USAGE,
  WATCH_USAGE,
  WHOAMI_USAGE,
} from './constants';

const USAGE_BY_COMMAND: Record<Command, string> = {
  [Command.Export]: EXPORT_USAGE,
  [Command.Import]: IMPORT_USAGE,
  [Command.Login]: LOGIN_USAGE,
  [Command.Logout]: LOGOUT_USAGE,
  [Command.Whoami]: WHOAMI_USAGE,
  [Command.Setup]: SETUP_USAGE,
  [Command.Verify]: VERIFY_USAGE,
  [Command.Extraction]: EXTRACTION_USAGE,
  [Command.Move]: MOVE_USAGE,
  [Command.Watch]: WATCH_USAGE,
};

function isCommand(value: string | undefined): value is Command {
  return Object.values(Command).some((known) => known === value);
}

export function isHelpRequest({ argv }: { argv: string[] }): boolean {
  return argv.includes(HELP_FLAG);
}

export function usageOfCommand({ command }: { command: string | undefined }): string {
  return isCommand(command) ? USAGE_BY_COMMAND[command] : USAGE;
}
