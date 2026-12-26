import { type Deadline, type Pause, type RecordDigestPort, type Stopwatch } from '@akasha/core';
import { type Fetcher } from '@akasha/client';
import { type FileRunner } from '../file-runner-port';
import { type RehearsalFiles } from '../rehearsal-files-port';
import { type DevServerLauncher } from '../dev-server-launcher-port';

export type DevServer = { pid: number | undefined; stop: () => Promise<void> };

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
