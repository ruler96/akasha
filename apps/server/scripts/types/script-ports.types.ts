import {
  type ChunkJudgmentRepository,
  type Deadline,
  type Pause,
  type RecordDigestPort,
  type RehearsalRepository,
  type Stopwatch,
} from '@akasha/core';
import { type Fetcher } from '@akasha/client';

export type FileRunner = {
  run: ({ command, args, directory }: { command: string; args: string[]; directory: string }) => Promise<{ stdout: string }>;
};

export type ServerDatabase = {
  execute: ({ statement, isRemote, persistTo }: { statement: string; isRemote: boolean; persistTo: string | null }) => void;
};

export type ServerConfigurationReader = { readText: () => string };

export type ReadOnlyBrain = {
  rehearsal: RehearsalRepository;
  judgments: ChunkJudgmentRepository;
  close: () => void;
};

export type RehearsalFiles = {
  namesIn: ({ directory }: { directory: string }) => string[];
  textOf: ({ path }: { path: string }) => string;
  isDirectory: ({ path }: { path: string }) => boolean;
  makeTemporaryDirectory: ({ parent, prefix }: { parent: string | null; prefix: string }) => string;
  openReadOnlyBrain: ({ path }: { path: string }) => ReadOnlyBrain;
};

export type DevServerHandle = { pid: number | undefined; stop: () => Promise<void> };

export type DevServerLauncher = {
  start: ({
    command,
    args,
    directory,
    logPath,
  }: {
    command: string;
    args: string[];
    directory: string;
    logPath: string;
  }) => DevServerHandle;
};

export type ServerScriptPorts = {
  httpFetch: Fetcher;
  deadline: Deadline;
  pause: Pause;
  stopwatch: Stopwatch;
  fileRunner: FileRunner;
  freePort: () => Promise<number>;
  devServers: DevServerLauncher;
  files: RehearsalFiles;
  digest: RecordDigestPort;
};
