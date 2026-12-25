import type { Fetcher } from '@akasha/client';
import type { Deadline, FreePortFinder, Pause } from '@akasha/core';
import type { CommandRunner, Hasher, RehearsalDependencies, ScriptFileSystem, ServerSpawner } from '../scripts/script-ports';

export type CommandCall = { command: string; args: string[]; directory: string };

export type CommandFailure = Error & { stdout: string; stderr: string };

const UNEXPECTED_CALL_MESSAGE = 'Unexpected call';
const STATE_DIRECTORY = '/state';

export function commandFailureOf({ message, stdout, stderr }: { message: string; stdout: string; stderr: string }): CommandFailure {
  return Object.assign(new Error(message), { stdout, stderr });
}

export function recordingCommandRunnerOf({ failingCommand }: { failingCommand: string | null }): {
  commandRunner: CommandRunner;
  calls: CommandCall[];
} {
  const calls: CommandCall[] = [];
  const commandRunner: CommandRunner = {
    run: async (call) => {
      calls.push(call);
      if (call.command === failingCommand) throw commandFailureOf({ message: 'boom', stdout: 'out', stderr: 'err' });
      return { stdout: '', stderr: '' };
    },
  };
  return { commandRunner, calls };
}

export function fileSystemOf({ files }: { files: Record<string, string> }): ScriptFileSystem {
  return {
    readText: ({ path }) => {
      const text = files[path];
      if (text === undefined) throw new Error(`${UNEXPECTED_CALL_MESSAGE}: ${path}`);
      return text;
    },
    isDirectory: ({ path }) => !path.endsWith('.json'),
    listNames: () => [],
    makeTemporaryDirectory: () => STATE_DIRECTORY,
    makeDirectoryInside: ({ parent, prefix }) => `${parent}/${prefix}1`,
  };
}

export function fixedHasherOf({ digest }: { digest: string }): Hasher {
  return { sha256Hex: () => digest };
}

export function rehearsalDependenciesOf({
  args,
  files,
  commandRunner,
}: {
  args: string[];
  files: Record<string, string>;
  commandRunner: CommandRunner;
}): RehearsalDependencies {
  const unexpected = async (): Promise<never> => {
    throw new Error(UNEXPECTED_CALL_MESSAGE);
  };
  const serverSpawner: ServerSpawner = {
    start: () => {
      throw new Error(UNEXPECTED_CALL_MESSAGE);
    },
  };
  const httpFetch: Fetcher = unexpected;
  const deadline: Deadline = { signalAfter: () => new AbortController().signal };
  const pause: Pause = async () => undefined;
  const freePortFinder: FreePortFinder = { freePort: unexpected, freePorts: unexpected };
  return {
    args,
    commandRunner,
    serverSpawner,
    fileSystem: fileSystemOf({ files }),
    hasher: fixedHasherOf({ digest: '' }),
    httpFetch,
    deadline,
    pause,
    freePortFinder,
  };
}
