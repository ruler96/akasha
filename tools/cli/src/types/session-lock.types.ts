import { type Pause, type Repeat, type FileSystem, type Random } from '@akasha/core';

export type LockOptions = {
  path: string;
  fileSystem: FileSystem;
  pause: Pause;
  repeat: Repeat;
  staleMilliseconds: number;
  retryMilliseconds: number;
  timeoutMilliseconds: number;
  beforeTakeOver: () => Promise<void>;
  touchFile: (target: { path: string; at: Date }) => Promise<void>;
  clock: () => number;
  random: Random;
};
