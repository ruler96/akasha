import type { BrainConnection, BrainConnector, Environment, Fetcher, Random, SessionLog, UserLocale, OAuthClientPort } from '@akasha/core';
import { runCommand } from '@akasha/media-preparer';
import { SESSION_LOG_TAIL_LINES } from './auth-constants';
import type { FileSystem } from '@akasha/core';
import type { HomeDirectory, RecordDigestPort } from '@akasha/core';
import type { Keychain } from '@akasha/core';

import { parseLoginCommandLine, runLogin, runLogout } from './login-command';
import { openBrowser } from './open-browser';
import { hasSession, openProgramOfEnvironment, originOfEnvironment, openSession } from './session';
import { reportingFailures } from './session-log';
import { parseSetupCommandLine, runSetup } from './setup-command';
import { parseWhoamiCommandLine, userLocaleOfSession, whoamiLines } from './whoami-command';
import { FALLBACK_USER_LOCALE, fetchWhoami, type SessionLock } from '@akasha/core';
import type { StartCallbackServer } from './types/callback-server.types';
import type { OpenedSession } from './types/session.types';

function announce(line: string): void {
  process.stdout.write(`${line}\n`);
}

function browserOpenerOf({ environment }: { environment: Environment }): (target: { address: string }) => Promise<void> {
  return ({ address }) => openBrowser({ program: openProgramOfEnvironment({ environment }), address, runner: runCommand });
}

type ProcessSessionInputs = {
  clock: () => number;
  random: Random;
  environment: Environment;
  keychain: Keychain;
  fileSystem: FileSystem;
  homeDirectory: HomeDirectory;
  connectBrain: BrainConnector;
  lock: SessionLock;
  attempts: SessionLog;
  newProviderFetcher: () => Fetcher;
  oauthClient: OAuthClientPort;
};

async function processUserLocale(inputs: ProcessSessionInputs): Promise<UserLocale> {
  return userLocaleOfSession(await openProcessSession({ ...inputs, locale: FALLBACK_USER_LOCALE.locale }));
}

export async function processLocaleOrFallback(inputs: ProcessSessionInputs): Promise<UserLocale> {
  const isSignedIn = await hasSession({
    environment: inputs.environment,
    origin: originOfEnvironment({ environment: inputs.environment, oauthClient: inputs.oauthClient }),
    keychain: inputs.keychain,
  });
  if (!isSignedIn) return FALLBACK_USER_LOCALE;
  return processUserLocale(inputs);
}

export function openProcessSession({
  clock,
  random,
  environment,
  keychain,
  fileSystem,
  homeDirectory,
  connectBrain,
  lock,
  attempts,
  newProviderFetcher,
  oauthClient,
  locale,
}: ProcessSessionInputs & { locale: string }): Promise<OpenedSession & { brain: BrainConnection }> {
  return openSession({
    environment,
    origin: originOfEnvironment({ environment, oauthClient }),
    keychain,
    lock,
    oauthClient,
    fetcher: newProviderFetcher(),
    attempts: reportingFailures({
      log: attempts,
      report: (message) => process.stderr.write(`${message}\n`),
      locale,
    }),
    clock,
  }).then((opened) => ({ ...opened, brain: connectBrain(opened) }));
}

export async function loginCommand({
  argv,
  clock,
  random,
  environment,
  keychain,
  fileSystem,
  homeDirectory,
  connectBrain,
  lock,
  attempts,
  newProviderFetcher,
  oauthClient,
  startCallback,
  digest,
}: ProcessSessionInputs & {
  argv: string[];
  startCallback: StartCallbackServer;
  digest: RecordDigestPort;
}): Promise<void> {
  const { url } = parseLoginCommandLine({ argv });
  const { locale } = await processLocaleOrFallback({
    clock,
    random,
    environment,
    keychain,
    fileSystem,
    homeDirectory,
    connectBrain,
    lock,
    attempts,
    newProviderFetcher,
    oauthClient,
  });
  return runLogin({
    startCallback,
    url,
    lock,
    keychain,
    oauthClient,
    fetcher: newProviderFetcher(),
    openBrowser: browserOpenerOf({ environment }),
    announce,
    locale,
    random,
    digest,
  });
}

export async function logoutCommand({
  clock,
  random,
  environment,
  keychain,
  fileSystem,
  homeDirectory,
  connectBrain,
  lock,
  attempts,
  newProviderFetcher,
  oauthClient,
}: ProcessSessionInputs): Promise<void> {
  const { locale } = await processLocaleOrFallback({
    clock,
    random,
    environment,
    keychain,
    fileSystem,
    homeDirectory,
    connectBrain,
    lock,
    attempts,
    newProviderFetcher,
    oauthClient,
  });
  return runLogout({ url: originOfEnvironment({ environment, oauthClient }), keychain, oauthClient, announce, locale });
}

export async function whoamiCommand({
  argv,
  clock,
  random,
  environment,
  keychain,
  fileSystem,
  homeDirectory,
  connectBrain,
  lock,
  attempts,
  newProviderFetcher,
  oauthClient,
}: ProcessSessionInputs & { argv: string[] }): Promise<void> {
  const { isVerbose } = parseWhoamiCommandLine({ argv });
  const { brain } = await openProcessSession({
    clock,
    random,
    environment,
    keychain,
    fileSystem,
    homeDirectory,
    connectBrain,
    lock,
    attempts,
    newProviderFetcher,
    oauthClient,
    locale: FALLBACK_USER_LOCALE.locale,
  });
  const whoami = await fetchWhoami({ brain });
  whoamiLines({ whoami }).forEach(announce);
  if (!isVerbose) return;
  (
    await attempts.tail({
      lines: SESSION_LOG_TAIL_LINES,
    })
  ).forEach(announce);
}

export async function setupCommand({
  argv,
  clock,
  random,
  environment,
  keychain,
  fileSystem,
  homeDirectory,
  connectBrain,
  lock,
  attempts,
  newProviderFetcher,
  oauthClient,
  startCallback,
  digest,
}: ProcessSessionInputs & {
  argv: string[];
  startCallback: StartCallbackServer;
  digest: RecordDigestPort;
}): Promise<void> {
  const { locale } = await processLocaleOrFallback({
    clock,
    random,
    environment,
    keychain,
    fileSystem,
    homeDirectory,
    connectBrain,
    lock,
    attempts,
    newProviderFetcher,
    oauthClient,
  });
  return runSetup({
    random,
    digest,
    arguments: parseSetupCommandLine({ argv }),
    runner: runCommand,
    keychain,
    lock,
    clock,
    oauthClient,
    fetcher: newProviderFetcher(),
    environment,
    isInteractive: process.stdin.isTTY,
    openBrowser: browserOpenerOf({ environment }),
    announce,
    locale,
    startCallback,
    connectBrain,
  });
}
