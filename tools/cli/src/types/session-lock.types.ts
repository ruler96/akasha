import { type Pause, type Repeat, type FileSystem, type HomeDirectory, type Random } from '@akasha/core';

export type MissingFileCheck = ({ error }: { error: unknown }) => boolean;

export type HomeDirectoryResolver = ({ homeDirectory }: { homeDirectory: HomeDirectory }) => string;

export type LockOptions = {
  path: string;
  fileSystem: FileSystem;
  isMissingFile: MissingFileCheck;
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
