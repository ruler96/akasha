import type { CommandRunner, Environment, Random, UserLocale } from '@akasha/core';
import { nodeFetcher, nodeRetryAdapters } from './adapters/node-adapters';
import { providerFetcherOf } from '@akasha/client';
import { SESSION_LOG_TAIL_LINES } from './auth-constants';
import type { Keychain } from './keychain';
import type { startCallbackServer } from './callback-server';
import { parseLoginCommandLine, runLogin, runLogout } from './login-command';
import { openBrowser } from './open-browser';
import { hasSession, openProgramOfEnvironment, originOfEnvironment, openSession, type OpenedSession } from './session';
import { createProcessSessionLog } from './session-log';
import { createProcessLock } from './session-lock';
import { parseSetupCommandLine, runSetup } from './setup-command';
import { FALLBACK_USER_LOCALE, fetchWhoami, parseWhoamiCommandLine, userLocaleOfSession, whoamiLines } from './whoami-command';

function announce(line: string): void {
  process.stdout.write(`${line}\n`);
}

function browserOpenerOf({
  environment,
  runner,
}: {
  environment: Environment;
  runner: CommandRunner;
}): (target: { address: string }) => Promise<void> {
  return ({ address }) => openBrowser({ program: openProgramOfEnvironment({ environment }), address, runner });
}

type ProcessSessionInputs = {
  clock: () => number;
  random: Random;
  environment: Environment;
  keychain: Keychain;
};

async function processUserLocale({ clock, random, environment, keychain }: ProcessSessionInputs): Promise<UserLocale> {
  return userLocaleOfSession(await openProcessSession({ clock, random, environment, keychain, locale: FALLBACK_USER_LOCALE.locale }));
}

export async function processLocaleOrFallback({ clock, random, environment, keychain }: ProcessSessionInputs): Promise<UserLocale> {
  const isSignedIn = await hasSession({ environment, origin: originOfEnvironment({ environment }), keychain });
  if (!isSignedIn) return FALLBACK_USER_LOCALE;
  return processUserLocale({ clock, random, environment, keychain });
}

export function openProcessSession({
  clock,
  random,
  environment,
  keychain,
  locale,
}: ProcessSessionInputs & { locale: string }): Promise<OpenedSession> {
  return openSession({
    environment,
    origin: originOfEnvironment({ environment }),
    keychain,
    lock: createProcessLock({ clock, random }),
    fetcher: providerFetcherOf({ ...nodeRetryAdapters(), fetcher: nodeFetcher() }),
    attempts: createProcessSessionLog({ clock, locale }),
    clock,
  });
}

export async function loginCommand({
  argv,
  clock,
  random,
  environment,
  keychain,
  runner,
  startCallback,
}: ProcessSessionInputs & {
  argv: string[];
  runner: CommandRunner;
  startCallback: typeof startCallbackServer;
}): Promise<void> {
  const { url } = parseLoginCommandLine({ argv });
  const { locale } = await processLocaleOrFallback({ clock, random, environment, keychain });
  return runLogin({
    startCallback,
    url,
    lock: createProcessLock({ clock, random }),
    keychain,
    fetcher: providerFetcherOf({ ...nodeRetryAdapters(), fetcher: nodeFetcher() }),
    openBrowser: browserOpenerOf({ environment, runner }),
    announce,
    locale,
  });
}

export async function logoutCommand({ clock, random, environment, keychain }: ProcessSessionInputs): Promise<void> {
  const { locale } = await processLocaleOrFallback({ clock, random, environment, keychain });
  return runLogout({ url: originOfEnvironment({ environment }), keychain, announce, locale });
}

export async function whoamiCommand({
  argv,
  clock,
  random,
  environment,
  keychain,
}: {
  argv: string[];
  clock: () => number;
  random: Random;
  environment: Environment;
  keychain: Keychain;
}): Promise<void> {
  const { isVerbose } = parseWhoamiCommandLine({ argv });
  const { session, fetcher } = await openProcessSession({ clock, random, environment, keychain, locale: FALLBACK_USER_LOCALE.locale });
  const whoami = await fetchWhoami({ session, fetcher });
  whoamiLines({ whoami }).forEach(announce);
  if (!isVerbose) return;
  (await createProcessSessionLog({ clock, locale: whoami.userLocale.locale }).tail({ lines: SESSION_LOG_TAIL_LINES })).forEach(announce);
}

export async function setupCommand({
  argv,
  clock,
  random,
  environment,
  keychain,
  runner,
  startCallback,
}: ProcessSessionInputs & {
  argv: string[];
  runner: CommandRunner;
  startCallback: typeof startCallbackServer;
}): Promise<void> {
  const { locale } = await processLocaleOrFallback({ clock, random, environment, keychain });
  return runSetup({
    arguments: parseSetupCommandLine({ argv }),
    runner,
    keychain,
    lock: createProcessLock({ clock, random }),
    clock,
    fetcher: providerFetcherOf({ ...nodeRetryAdapters(), fetcher: nodeFetcher() }),
    environment,
    isInteractive: process.stdin.isTTY,
    openBrowser: browserOpenerOf({ environment, runner }),
    announce,
    locale,
    startCallback,
  });
}
