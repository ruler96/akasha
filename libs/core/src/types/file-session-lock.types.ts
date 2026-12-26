import type { FileSystem } from '../file-system-port';
import type { Pause } from '../pause-port';
import type { Random } from '../random-port';
import type { Repeat } from '../timing-port';

export type FileSessionLockOptions = {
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

export type FileSessionLockSettings = {
  path: string;
  directoryPath: string;
  fileSystem: FileSystem;
  pause: Pause;
  repeat: Repeat;
  staleMilliseconds?: number;
  retryMilliseconds?: number;
  timeoutMilliseconds?: number;
  beforeTakeOver?: () => Promise<void>;
  touchFile?: (target: { path: string; at: Date }) => Promise<void>;
  clock: () => number;
  random: Random;
};
