import { CommandOutcomeKind, type CommandResult, type CommandRunner } from '@akasha/media-preparer';
import {
  SECURITY_ACCOUNT_FLAG,
  SECURITY_HEXADECIMAL_DATA_FLAG,
  SECURITY_INTERACTIVE_FLAG,
  SECURITY_ITEM_NOT_FOUND_STATUS,
  SECURITY_PROGRAM,
  SECURITY_SERVICE_FLAG,
  SecurityCommand,
} from '../../src/auth-constants';

const HEXADECIMAL_ENCODING = 'hex';
const SUCCESS_STATUS = 0;
const INTERACTIVE_SEPARATOR = ' ';
const INTERACTIVE_LINE_END = '\n';

function valueOf({ tokens, flag }: { tokens: string[]; flag: string }): string {
  const value = tokens[tokens.indexOf(flag) + 1];
  if (value === undefined) throw new Error(`security: missing ${flag}`);
  return value;
}

function commandOf({ tokens }: { tokens: string[] }): string {
  const command = tokens[0];
  if (command === undefined) throw new Error('security: missing command');
  return command;
}

function completed({ status, output }: { status: number; output: string }): CommandResult {
  return { kind: CommandOutcomeKind.Completed, status, output, errorOutput: '' };
}

export function createFakeSecurityCli(): { runner: CommandRunner; passwords: Map<string, string> } {
  const passwords = new Map<string, string>();
  const run = ({ command, tokens }: { command: string; tokens: string[] }): CommandResult => {
    const key = `${valueOf({ tokens, flag: SECURITY_SERVICE_FLAG })}/${valueOf({ tokens, flag: SECURITY_ACCOUNT_FLAG })}`;
    const stored = passwords.get(key);
    if (command === SecurityCommand.AddPassword) {
      passwords.set(key, Buffer.from(valueOf({ tokens, flag: SECURITY_HEXADECIMAL_DATA_FLAG }), HEXADECIMAL_ENCODING).toString('utf8'));
      return completed({ status: SUCCESS_STATUS, output: '' });
    }
    if (stored === undefined) return completed({ status: SECURITY_ITEM_NOT_FOUND_STATUS, output: '' });
    if (command === SecurityCommand.DeletePassword) {
      passwords.delete(key);
      return completed({ status: SUCCESS_STATUS, output: '' });
    }
    return completed({ status: SUCCESS_STATUS, output: stored });
  };
  const runner: CommandRunner = async ({ program, args, input }) => {
    if (program !== SECURITY_PROGRAM) throw new Error(`unexpected program ${program}`);
    if (args[0] === SECURITY_INTERACTIVE_FLAG) {
      const line = input === null ? '' : input.replace(INTERACTIVE_LINE_END, '');
      const tokens = line.split(INTERACTIVE_SEPARATOR);
      return run({ command: commandOf({ tokens }), tokens });
    }
    return run({ command: commandOf({ tokens: args }), tokens: args });
  };
  return { runner, passwords };
}
