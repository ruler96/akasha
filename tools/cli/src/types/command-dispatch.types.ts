import type { MediaPreparer } from '@akasha/media-preparer';
import type {
  BrainConnector,
  CommandRunner,
  Environment,
  FileSystem,
  HomeDirectory,
  Keychain,
  OAuthClientPort,
  Pause,
  Random,
  RecordDigestPort,
  Repeat,
  SessionLock,
  SessionLog,
} from '@akasha/core';
import type { Fetcher } from '@akasha/client';
import type { StartCallbackServer } from '../callback-server-port';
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
  runner: CommandRunner;
  lock: SessionLock;
  attempts: SessionLog;
  newProviderFetcher: () => Fetcher;
  newLocalPreparer: NewLocalPreparer;
  oauthClient: OAuthClientPort;
};

export type NewLocalPreparer = ({ prefersSips }: { prefersSips: boolean }) => Promise<MediaPreparer>;
