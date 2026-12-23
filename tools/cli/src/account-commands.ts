import type { UserLocale } from '@akasha/core';
import { NODE_FETCHER, NODE_RETRY_ADAPTERS, processEnvironment } from './node-adapters';
import { providerFetcherOf } from '@akasha/client';
import { runCommand } from '@akasha/media-preparer';
import { SESSION_LOG_TAIL_LINES } from './auth-constants';
import { createKeychain } from './keychain';
import { parseLoginCommandLine, runLogin, runLogout } from './login-command';
import { openBrowser } from './open-browser';
import {
  hasSession,
  keychainServiceOfEnvironment,
  openProgramOfEnvironment,
  originOfEnvironment,
  openSession,
  type OpenedSession,
} from './session';
import { createProcessSessionLog } from './session-log';
import { createProcessLock } from './session-lock';
import { parseSetupCommandLine, runSetup } from './setup-command';
import { FALLBACK_USER_LOCALE, fetchWhoami, parseWhoamiCommandLine, userLocaleOfSession, whoamiLines } from './whoami-command';

const keychain = createKeychain({
  platform: process.platform,
  runner: runCommand,
  service: keychainServiceOfEnvironment({ environment: processEnvironment() }),
});
const lock = createProcessLock();

function announce(line: string): void {
  process.stdout.write(`${line}\n`);
}

function openProcessBrowser({ address }: { address: string }): Promise<void> {
  return openBrowser({ program: openProgramOfEnvironment({ environment: processEnvironment() }), address, runner: runCommand });
}

async function processUserLocale(): Promise<UserLocale> {
  return userLocaleOfSession(await openProcessSession({ locale: FALLBACK_USER_LOCALE.locale }));
}

export async function processLocaleOrFallback(): Promise<UserLocale> {
  const environment = processEnvironment();
  const isSignedIn = await hasSession({ environment, origin: originOfEnvironment({ environment }), keychain });
  if (!isSignedIn) return FALLBACK_USER_LOCALE;
  return processUserLocale();
}

export function openProcessSession({ locale }: { locale: string }): Promise<OpenedSession> {
  return openSession({
    environment: processEnvironment(),
    origin: originOfEnvironment({ environment: processEnvironment() }),
    keychain,
    lock,
    fetcher: providerFetcherOf({ ...NODE_RETRY_ADAPTERS, fetcher: NODE_FETCHER }),
    attempts: createProcessSessionLog({ locale }),
  });
}

export async function loginCommand({ argv }: { argv: string[] }): Promise<void> {
  const { url } = parseLoginCommandLine({ argv });
  const { locale } = await processLocaleOrFallback();
  return runLogin({
    url,
    lock,
    keychain,
    fetcher: providerFetcherOf({ ...NODE_RETRY_ADAPTERS, fetcher: NODE_FETCHER }),
    openBrowser: openProcessBrowser,
    announce,
    locale,
  });
}

export async function logoutCommand(): Promise<void> {
  const { locale } = await processLocaleOrFallback();
  return runLogout({ url: originOfEnvironment({ environment: processEnvironment() }), keychain, announce, locale });
}

export async function whoamiCommand({ argv }: { argv: string[] }): Promise<void> {
  const { isVerbose } = parseWhoamiCommandLine({ argv });
  const { session, fetcher } = await openProcessSession({ locale: FALLBACK_USER_LOCALE.locale });
  const whoami = await fetchWhoami({ session, fetcher });
  whoamiLines({ whoami }).forEach(announce);
  if (!isVerbose) return;
  (await createProcessSessionLog({ locale: whoami.userLocale.locale }).tail({ lines: SESSION_LOG_TAIL_LINES })).forEach(announce);
}

export async function setupCommand({ argv }: { argv: string[] }): Promise<void> {
  const { locale } = await processLocaleOrFallback();
  return runSetup({
    arguments: parseSetupCommandLine({ argv }),
    runner: runCommand,
    keychain,
    lock,
    fetcher: providerFetcherOf({ ...NODE_RETRY_ADAPTERS, fetcher: NODE_FETCHER }),
    environment: processEnvironment(),
    isInteractive: process.stdin.isTTY,
    openBrowser: openProcessBrowser,
    announce,
    locale,
  });
}
