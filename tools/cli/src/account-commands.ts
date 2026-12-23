import type { Random } from '@akasha/core';
import { nodeFetcher, nodeRetryAdapters, processEnvironment } from './node-adapters';
import { providerFetcherOf } from '@akasha/client';
import { runCommand } from '@akasha/media-preparer';
import { SESSION_LOG_TAIL_LINES } from './auth-constants';
import { createKeychain } from './keychain';
import type { startCallbackServer } from './callback-server';
import { parseLoginCommandLine, runLogin, runLogout } from './login-command';
import { openBrowser } from './open-browser';
import { keychainServiceOfEnvironment, openProgramOfEnvironment, originOfEnvironment, openSession, type OpenedSession } from './session';
import { createProcessSessionLog } from './session-log';
import { createProcessLock } from './session-lock';
import { parseSetupCommandLine, runSetup } from './setup-command';
import { fetchWhoami, parseWhoamiCommandLine, whoamiLines } from './whoami-command';

const keychain = createKeychain({
  platform: process.platform,
  runner: runCommand,
  service: keychainServiceOfEnvironment({ environment: processEnvironment() }),
});

function announce(line: string): void {
  process.stdout.write(`${line}\n`);
}

function openProcessBrowser({ address }: { address: string }): Promise<void> {
  return openBrowser({ program: openProgramOfEnvironment({ environment: processEnvironment() }), address, runner: runCommand });
}

export function openProcessSession({ clock, random }: { clock: () => number; random: Random }): Promise<OpenedSession> {
  return openSession({
    environment: processEnvironment(),
    origin: originOfEnvironment({ environment: processEnvironment() }),
    keychain,
    lock: createProcessLock({ clock, random }),
    fetcher: providerFetcherOf({ ...nodeRetryAdapters(), fetcher: nodeFetcher() }),
    attempts: createProcessSessionLog({ clock }),
    clock,
  });
}

export function loginCommand({
  argv,
  clock,
  random,
  startCallback,
}: {
  argv: string[];
  clock: () => number;
  random: Random;
  startCallback: typeof startCallbackServer;
}): Promise<void> {
  const { url } = parseLoginCommandLine({ argv });
  return runLogin({
    startCallback,
    url,
    lock: createProcessLock({ clock, random }),
    keychain,
    fetcher: providerFetcherOf({ ...nodeRetryAdapters(), fetcher: nodeFetcher() }),
    openBrowser: openProcessBrowser,
    announce,
  });
}

export function logoutCommand(): Promise<void> {
  return runLogout({ url: originOfEnvironment({ environment: processEnvironment() }), keychain, announce });
}

export async function whoamiCommand({ argv, clock, random }: { argv: string[]; clock: () => number; random: Random }): Promise<void> {
  const { isVerbose } = parseWhoamiCommandLine({ argv });
  const { session, fetcher } = await openProcessSession({ clock, random });
  whoamiLines({ whoami: await fetchWhoami({ session, fetcher }) }).forEach(announce);
  if (!isVerbose) return;
  (await createProcessSessionLog({ clock }).tail({ lines: SESSION_LOG_TAIL_LINES })).forEach(announce);
}

export function setupCommand({
  argv,
  clock,
  random,
  startCallback,
}: {
  argv: string[];
  clock: () => number;
  random: Random;
  startCallback: typeof startCallbackServer;
}): Promise<void> {
  return runSetup({
    arguments: parseSetupCommandLine({ argv }),
    runner: runCommand,
    keychain,
    lock: createProcessLock({ clock, random }),
    clock,
    fetcher: providerFetcherOf({ ...nodeRetryAdapters(), fetcher: nodeFetcher() }),
    environment: processEnvironment(),
    isInteractive: process.stdin.isTTY,
    openBrowser: openProcessBrowser,
    announce,
    startCallback,
  });
}
