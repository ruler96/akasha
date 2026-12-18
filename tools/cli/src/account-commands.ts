import { runCommand } from '@akasha/media-preparer';
import { createKeychain } from './keychain';
import { parseLoginCommandLine, runLogin, runLogout } from './login-command';
import { withRateLimitRetry } from './retry-fetcher';
import { keychainServiceOfEnvironment, openProgramOfEnvironment, originOfEnvironment, openSession, type OpenedSession } from './session';
import { createProcessLock } from './session-lock';
import { parseSetupCommandLine, runSetup } from './setup-command';
import { fetchWhoami, whoamiLines } from './whoami-command';

const OPEN_SUCCESS_STATUS = 0;

const keychain = createKeychain({
  platform: process.platform,
  runner: runCommand,
  service: keychainServiceOfEnvironment({ environment: process.env }),
});
const lock = createProcessLock();

function announce(line: string): void {
  process.stdout.write(`${line}\n`);
}

async function openBrowser({ address }: { address: string }): Promise<void> {
  const { status } = await runCommand({ program: openProgramOfEnvironment({ environment: process.env }), args: [address], input: null });
  if (status !== OPEN_SUCCESS_STATUS) throw new Error('Could not open the browser');
}

export function openProcessSession(): Promise<OpenedSession> {
  return openSession({
    environment: process.env,
    origin: originOfEnvironment({ environment: process.env }),
    keychain,
    lock,
    fetcher: withRateLimitRetry({ fetcher: fetch }),
  });
}

export function loginCommand({ argv }: { argv: string[] }): Promise<void> {
  const { url } = parseLoginCommandLine({ argv });
  return runLogin({ url, keychain, fetcher: fetch, openBrowser, announce });
}

export function logoutCommand(): Promise<void> {
  return runLogout({ url: originOfEnvironment({ environment: process.env }), keychain, announce });
}

export async function whoamiCommand(): Promise<void> {
  const { session, fetcher } = await openProcessSession();
  whoamiLines({ whoami: await fetchWhoami({ session, fetcher }) }).forEach(announce);
}

export function setupCommand({ argv }: { argv: string[] }): Promise<void> {
  return runSetup({
    arguments: parseSetupCommandLine({ argv }),
    runner: runCommand,
    keychain,
    lock,
    fetcher: fetch,
    environment: process.env,
    isInteractive: process.stdin.isTTY,
    openBrowser,
    announce,
  });
}
