import type { ChildProcessByStdio, SpawnSyncReturns } from 'node:child_process';
import type { Readable } from 'node:stream';

export type ProcessInvocation = {
  program: string;
  args: string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMilliseconds?: number;
  maxBufferBytes?: number;
};

export type ProcessSpawner = {
  runSync(invocation: ProcessInvocation): SpawnSyncReturns<string>;
  start(invocation: ProcessInvocation): ChildProcessByStdio<null, Readable, Readable>;
};
