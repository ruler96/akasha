import type { SqlDatabase } from '@akasha/core';

export type FileRunner = {
  run: ({ command, args, directory }: { command: string; args: string[]; directory: string }) => Promise<{ stdout: string }>;
};

export type ServerDatabase = {
  execute: ({ statement, isRemote, persistTo }: { statement: string; isRemote: boolean; persistTo: string | null }) => void;
};

export type ServerConfiguration = { readText: () => string };

type RehearsalStatement = { all: () => unknown[]; get: () => unknown };

export type ReadOnlyDatabase = {
  prepare: (statement: string) => RehearsalStatement;
  sql: SqlDatabase;
  close: () => void;
};

export type RehearsalFiles = {
  namesIn: ({ directory }: { directory: string }) => string[];
  textOf: ({ path }: { path: string }) => string;
  isDirectory: ({ path }: { path: string }) => boolean;
  makeTemporaryDirectory: () => string;
  openReadOnlyDatabase: ({ path }: { path: string }) => ReadOnlyDatabase;
};

type DevServer = { pid: number | undefined; stop: () => Promise<void> };

export type DevServerLauncher = {
  start: ({ command, args, directory, logPath }: { command: string; args: string[]; directory: string; logPath: string }) => DevServer;
};
