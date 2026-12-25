import type {
  BrainConnector,
  Environment,
  FileSystem,
  HomeDirectory,
  Pause,
  Random,
  RecordDigestPort,
  Repeat,
} from '@akasha/core';
import type { StartCallbackServer } from '../callback-server';
import type { Keychain } from '../keychain';
import type { VerifyCostEstimator } from '../import-command';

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
};
