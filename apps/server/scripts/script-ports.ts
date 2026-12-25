import type { Fetcher } from '@akasha/client';
import type { Deadline, FreePortFinder, Pause, SqlParameter, Stopwatch } from '@akasha/core';

export type FileRunner = {
  run: ({ command, args, directory }: { command: string; args: string[]; directory: string }) => Promise<{ stdout: string }>;
};

export type ServerDatabase = {
  execute: ({ statement, isRemote, persistTo }: { statement: string; isRemote: boolean; persistTo: string | null }) => void;
};

export type ServerConfiguration = { readText: () => string };

export type CommandRunner = {
  run: ({ command, args, directory }: { command: string; args: string[]; directory: string }) => Promise<unknown>;
};

export type ServerProcess = { processIdentifier: number | undefined; stop: () => Promise<void> };

export type ServerSpawner = {
  start: ({ command, args, directory, logPath }: { command: string; args: string[]; directory: string; logPath: string }) => ServerProcess;
};

export type ScriptFileSystem = {
  readText: ({ path }: { path: string }) => string;
  isDirectory: ({ path }: { path: string }) => boolean;
  listNames: ({ directory }: { directory: string }) => string[];
  makeTemporaryDirectory: ({ prefix }: { prefix: string }) => string;
  makeDirectoryInside: ({ parent, prefix }: { parent: string; prefix: string }) => string;
};

export type Hasher = { sha256Hex: ({ bytes }: { bytes: Uint8Array }) => string };

export type ReadOnlyDatabase = {
  prepare: (sql: string) => { all: (...params: SqlParameter[]) => unknown[]; get: (...params: SqlParameter[]) => unknown };
  close: () => void;
};

export type DatabaseOpener = { openReadOnly: ({ path }: { path: string }) => ReadOnlyDatabase };

export type RehearsalDependencies = {
  args: string[];
  commandRunner: CommandRunner;
  serverSpawner: ServerSpawner;
  fileSystem: ScriptFileSystem;
  hasher: Hasher;
  httpFetch: Fetcher;
  deadline: Deadline;
  pause: Pause;
  freePortFinder: FreePortFinder;
};

export type CutoverRehearseDependencies = RehearsalDependencies & { databaseOpener: DatabaseOpener; stopwatch: Stopwatch };
