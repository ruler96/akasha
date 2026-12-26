import type { BrainConnector, Environment, Fetcher, Random, SessionLog, OAuthClientPort } from '@akasha/core';
import type { FileSystem } from '@akasha/core';
import type { Keychain } from '@akasha/core';
import type { RequiredHomeDirectory } from '@akasha/core';
import { type SessionLock } from '@akasha/core';

export type ProcessSessionInputs = {
  clock: () => number;
  random: Random;
  environment: Environment;
  keychain: Keychain;
  fileSystem: FileSystem;
  homeDirectory: RequiredHomeDirectory;
  connectBrain: BrainConnector;
  lock: SessionLock;
  attempts: SessionLog;
  newProviderFetcher: () => Fetcher;
  oauthClient: OAuthClientPort;
};
