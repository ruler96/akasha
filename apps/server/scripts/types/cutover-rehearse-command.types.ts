import type { Fetcher } from '@akasha/client';
import type { Deadline, Pause, Stopwatch } from '@akasha/core';
import type { FileRunner, DevServerLauncher, RehearsalFiles } from '../../src/types/script-ports.types';

export type RehearsalPorts = {
  httpFetch: Fetcher;
  deadline: Deadline;
  pause: Pause;
  stopwatch: Stopwatch;
  fileRunner: FileRunner;
  freePort: () => Promise<number>;
  devServers: DevServerLauncher;
  files: RehearsalFiles;
};
