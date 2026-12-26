import { brainConnectionOf } from '@akasha/client/adapters';
import { createProcessLock } from './adapters/session-lock-adapter';
import { createProcessSessionLog } from './adapters/session-log-adapter';
import { DEFAULT_LOCALE, MEDIA_PDF_TEXT_CEILING_BYTES, systemClock, tokenFailureOf, type BrainConnector } from '@akasha/core';
import { nodeRecordDigest } from './adapters/record-digest-adapter';
import { systemRandom } from './adapters/random-adapter';
import { localToolboxOf, mediaPreparerOf, runCommand } from '@akasha/media-preparer';
import { verifyCostEstimatorOf } from './adapters/verifier-cost-adapter';
import { callbackServerStarterOf } from './callback-server';
import { nodeLoopbackListener } from '@akasha/loopback-listener-adapters';
import { loginCommand, logoutCommand, openProcessSession, processLocaleOrFallback, setupCommand, whoamiCommand } from './account-commands';
import { Command, FAILURE_EXIT_CODE, RETRY_FAILED_FLAG } from './constants';
import {
  nodeEnvironmentOf,
  nodeFetcher,
  nodeRequiredHomeDirectoryOf,
  nodeRepeatOf,
  nodePauseOf,
  nodeRetryAdapters,
} from './adapters/node-adapters';
import { MEDIA_TRANSFER_POLICY, oauthClientOf } from '@akasha/client';
import { cliProviderFetcherOf } from './provider-fetcher-composition';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { dispatchCommand } from './command-dispatch';
import type { CommandDependencies } from './types/command-dispatch.types';
import { errorTextOf, failureOutputOf } from './command-failure';
import { keychainServiceOfEnvironment } from './session';
import { createKeychain } from './keychain';

const connectBrain: BrainConnector = ({ session, fetcher }) =>
  brainConnectionOf({ session, fetcher, transferPolicy: MEDIA_TRANSFER_POLICY });
const clock = systemClock.now;
const random = systemRandom();
const fileSystem = nodeFileSystemOf();

function resolvedHomeDirectoryOrExit(): string {
  try {
    return nodeRequiredHomeDirectoryOf()();
  } catch (error) {
    process.stderr.write(`${errorTextOf({ error, locale: DEFAULT_LOCALE })}\n`);
    return process.exit(FAILURE_EXIT_CODE);
  }
}

const homeDirectory = resolvedHomeDirectoryOrExit();
const recordDigest = nodeRecordDigest();
const temporaryParent = fileSystem.temporaryParent();
const startCallbackServer = callbackServerStarterOf({ listen: nodeLoopbackListener() });
const environment = nodeEnvironmentOf();
const keychain = createKeychain({
  platform: process.platform,
  runner: runCommand,
  service: keychainServiceOfEnvironment({ environment }),
});

const processLock = createProcessLock({ clock, random, fileSystem, homeDirectory, pause: nodePauseOf(), repeat: nodeRepeatOf() });
const processSessionLog = createProcessSessionLog({ clock, fileSystem, homeDirectory });
const newProviderFetcher = () => cliProviderFetcherOf({ ...nodeRetryAdapters(), timedFetcher: nodeFetcher() });
const oauthClient = oauthClientOf({ tokenFailureOf });

const dependencies: CommandDependencies = {
  clock,
  random,
  environment,
  keychain,
  fileSystem,
  homeDirectory,
  connectBrain,
  lock: processLock,
  attempts: processSessionLog,
  newProviderFetcher,
  newLocalPreparer: async ({ prefersSips }) =>
    mediaPreparerOf({ toolboxOf: await localToolboxOf({ run: runCommand, prefersSips }), textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES }),
  oauthClient,
  digest: recordDigest,
  startCallback: startCallbackServer,
  temporaryParent,
  platform: process.platform,
  estimateCostUsd: verifyCostEstimatorOf(),
  repeat: nodeRepeatOf(),
  pause: nodePauseOf(),
  runner: runCommand,
};

dispatchCommand({ argv: process.argv.slice(2), dependencies }).catch(async (error: unknown) => {
  process.stderr.write(`${await failureOutputOf({ error, userLocaleOf: () => processLocaleOrFallback(dependencies) })}\n`);
  process.exit(FAILURE_EXIT_CODE);
});
