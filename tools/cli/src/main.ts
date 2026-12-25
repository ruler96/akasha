import { brainConnectionOf } from '@akasha/client/adapters';
import { systemClock, type BrainConnector } from '@akasha/core';
import { tmpdir } from 'node:os';
import { nodeRecordDigest } from './adapters/record-digest-adapter';
import { systemRandom } from './adapters/random-adapter';
import { runCommand } from '@akasha/media-preparer';
import { verifyCostEstimatorOf } from './adapters/verifier-cost-adapter';
import { callbackServerStarterOf } from './callback-server';
import { nodeLoopbackListener } from './adapters/node-adapters';
import { processLocaleOrFallback } from './account-commands';
import { FAILURE_EXIT_CODE } from './constants';
import { nodeEnvironmentOf, nodeHomeDirectoryOf, nodeRepeatOf, nodePauseOf } from './adapters/node-adapters';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { dispatchCommand, type CommandDependencies } from './command-dispatch';
import { failureOutputOf } from './command-failure';
import { keychainServiceOfEnvironment } from './session';
import { createKeychain } from './keychain';

const connectBrain: BrainConnector = brainConnectionOf;
const clock = systemClock.now;
const random = systemRandom();
const fileSystem = nodeFileSystemOf();
const homeDirectory = nodeHomeDirectoryOf();
const recordDigest = nodeRecordDigest();
const temporaryParent = tmpdir();
const startCallbackServer = callbackServerStarterOf({ listen: nodeLoopbackListener() });
const environment = nodeEnvironmentOf();
const keychain = createKeychain({
  platform: process.platform,
  runner: runCommand,
  service: keychainServiceOfEnvironment({ environment }),
});

const dependencies: CommandDependencies = {
  clock,
  random,
  environment,
  keychain,
  fileSystem,
  homeDirectory,
  connectBrain,
  digest: recordDigest,
  startCallback: startCallbackServer,
  temporaryParent,
  platform: process.platform,
  estimateCostUsd: verifyCostEstimatorOf(),
  repeat: nodeRepeatOf(),
  pause: nodePauseOf(),
};

dispatchCommand({ argv: process.argv.slice(2), dependencies }).catch(async (error: unknown) => {
  process.stderr.write(`${await failureOutputOf({ error, userLocaleOf: () => processLocaleOrFallback(dependencies) })}\n`);
  process.exit(FAILURE_EXIT_CODE);
});
