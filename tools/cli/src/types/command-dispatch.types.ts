import type { Fetcher } from '@akasha/client';
import type {
  BrainConnector,
  Environment,
  FileSystem,
  HomeDirectory,
  Keychain,
  Pause,
  Random,
  RecordDigestPort,
  Repeat,
  SessionLock,
  SessionLog,
} from '@akasha/core';
import type { StartCallbackServer } from './callback-server.types';
import type { VerifyCostEstimator } from './import-command.types';

export type CommandDependencies = {
  clock: () => number;
  random: Random;
  environment: Environment;
  keychain: Keychain;
  fileSystem: FileSystem;
  homeDirectory: HomeDirectory;
  connectBrain: BrainConnector;
  digest: RecordDigestPort;
  startCallback: StartCallbackServer;
  temporaryParent: string;
  platform: string;
  estimateCostUsd: VerifyCostEstimator;
  repeat: Repeat;
  pause: Pause;
  lock: SessionLock;
  attempts: SessionLog;
  newProviderFetcher: () => Fetcher;
};
