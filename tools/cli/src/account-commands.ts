import { nodeFetcher, nodeRetryAdapters } from './node-adapters';
import { providerFetcherOf } from '@akasha/client';
import { runCommand } from '@akasha/media-preparer';
import { SESSION_LOG_TAIL_LINES } from './auth-constants';
import type { Keychain } from './keychain';
import type { startCallbackServer } from './callback-server';
import { parseLoginCommandLine, runLogin, runLogout } from './login-command';
import { openBrowser } from './open-browser';
import { openProgramOfEnvironment, originOfEnvironment, openSession, type OpenedSession, type SessionEnvironment } from './session';
import { createProcessSessionLog } from './session-log';
import { createProcessLock } from './session-lock';
import { parseSetupCommandLine, runSetup } from './setup-command';
import { fetchWhoami, parseWhoamiCommandLine, whoamiLines } from './whoami-command';

function announce(line: string): void {
  process.stdout.write(`${line}\n`);
}

function browserOpenerOf({ environment }: { environment: SessionEnvironment }): (target: { address: string }) => Promise<void> {
  return ({ address }) => openBrowser({ program: openProgramOfEnvironment({ environment }), address, runner: runCommand });
}

export function openProcessSession({
  clock,
  environment,
  keychain,
}: {
  clock: () => number;
  environment: SessionEnvironment;
  keychain: Keychain;
}): Promise<OpenedSession> {
  return openSession({
    environment,
    origin: originOfEnvironment({ environment }),
    keychain,
    lock: createProcessLock({ clock }),
    fetcher: providerFetcherOf({ ...nodeRetryAdapters(), fetcher: nodeFetcher() }),
    attempts: createProcessSessionLog({ clock }),
    clock,
  });
}

export function loginCommand({
  argv,
  clock,
  environment,
  keychain,
  startCallback,
}: {
  argv: string[];
  clock: () => number;
  environment: SessionEnvironment;
  keychain: Keychain;
  startCallback: typeof startCallbackServer;
}): Promise<void> {
  const { url } = parseLoginCommandLine({ argv });
  return runLogin({
    startCallback,
    url,
    lock: createProcessLock({ clock }),
    keychain,
    fetcher: providerFetcherOf({ ...nodeRetryAdapters(), fetcher: nodeFetcher() }),
    openBrowser: browserOpenerOf({ environment }),
    announce,
  });
}

export function logoutCommand({ environment, keychain }: { environment: SessionEnvironment; keychain: Keychain }): Promise<void> {
  return runLogout({ url: originOfEnvironment({ environment }), keychain, announce });
}

export async function whoamiCommand({
  argv,
  clock,
  environment,
  keychain,
}: {
  argv: string[];
  clock: () => number;
  environment: SessionEnvironment;
  keychain: Keychain;
}): Promise<void> {
  const { isVerbose } = parseWhoamiCommandLine({ argv });
  const { session, fetcher } = await openProcessSession({ clock, environment, keychain });
  whoamiLines({ whoami: await fetchWhoami({ session, fetcher }) }).forEach(announce);
  if (!isVerbose) return;
  (await createProcessSessionLog({ clock }).tail({ lines: SESSION_LOG_TAIL_LINES })).forEach(announce);
}

export function setupCommand({
  argv,
  clock,
  environment,
  keychain,
  startCallback,
}: {
  argv: string[];
  clock: () => number;
  environment: SessionEnvironment;
  keychain: Keychain;
  startCallback: typeof startCallbackServer;
}): Promise<void> {
  return runSetup({
    arguments: parseSetupCommandLine({ argv }),
    runner: runCommand,
    keychain,
    lock: createProcessLock({ clock }),
    clock,
    fetcher: providerFetcherOf({ ...nodeRetryAdapters(), fetcher: nodeFetcher() }),
    environment,
    isInteractive: process.stdin.isTTY,
    openBrowser: browserOpenerOf({ environment }),
    announce,
    startCallback,
  });
}
