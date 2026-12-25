import { spawn, spawnSync } from 'node:child_process';
import type { Page } from 'playwright-core';
import { signInWithRole } from './browser';
import {
  CLI_ENTRY,
  CLI_LOGIN_TIMEOUT_MILLISECONDS,
  KEYCHAIN_SERVICE_PREFIX,
  SECURITY_PROGRAM,
  SERVER_ORIGIN,
  TRUE_PROGRAM,
  TSX_BINARY,
} from './constants';
import type { E2ePorts } from './ports';

const KEYCHAIN_ITEM_NOT_FOUND_STATUS = 44;
const ADDRESS_PATTERN = /Opening (\S+)/;
const ADDRESS_CAPTURE_INDEX = 1;

export type CliResult = { status: number; output: string };

function cliEnvironment({ keychainService, ports }: { keychainService: string; ports: E2ePorts }): NodeJS.ProcessEnv {
  const { AKASHA_TOKEN: ignoredToken, ...inherited } = ports.inheritedEnvironment();
  return { ...inherited, AKASHA_URL: SERVER_ORIGIN, AKASHA_KEYCHAIN_SERVICE: keychainService, AKASHA_OPEN_PROGRAM: TRUE_PROGRAM };
}

export function newKeychainService({ ports }: { ports: E2ePorts }): string {
  return `${KEYCHAIN_SERVICE_PREFIX}${ports.random.uuid()}`;
}

export function hasKeychainItem({ keychainService }: { keychainService: string }): boolean {
  const { status } = spawnSync(SECURITY_PROGRAM, ['find-generic-password', '-s', keychainService], { stdio: 'ignore' });
  return status !== KEYCHAIN_ITEM_NOT_FOUND_STATUS;
}

export function deleteKeychainItems({ keychainService }: { keychainService: string }): void {
  spawnSync(SECURITY_PROGRAM, ['delete-generic-password', '-s', keychainService], { stdio: 'ignore' });
}

export function runCli({ args, keychainService, ports }: { args: string[]; keychainService: string; ports: E2ePorts }): CliResult {
  const { status, stdout, stderr } = spawnSync(TSX_BINARY, [CLI_ENTRY, ...args], {
    env: cliEnvironment({ keychainService, ports }),
    encoding: 'utf8',
  });
  return { status: status === null ? 1 : status, output: `${stdout}${stderr}` };
}

export async function loginWithCli({
  page,
  keychainService,
  role,
  ports,
}: {
  page: Page;
  keychainService: string;
  role: string;
  ports: E2ePorts;
}): Promise<CliResult> {
  const child = spawn(TSX_BINARY, [CLI_ENTRY, 'login', '--url', SERVER_ORIGIN], {
    env: cliEnvironment({ keychainService, ports }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const output: string[] = [];
  const finished = new Promise<number>((resolve) => child.on('close', (status) => resolve(status === null ? 1 : status)));
  const opening = new Promise<string>((resolve, reject) => {
    child.stdout.on('data', (chunk: Buffer) => {
      output.push(chunk.toString('utf8'));
      const address = ADDRESS_PATTERN.exec(output.join(''))?.[ADDRESS_CAPTURE_INDEX];
      if (address !== undefined) resolve(address);
    });
    child.on('error', reject);
    void finished.then(() => reject(new Error(`Login ended before it asked for the browser: ${output.join('')}`)));
  });
  child.stderr.on('data', (chunk: Buffer) => output.push(chunk.toString('utf8')));
  const killTimer = new AbortController();
  const killing = ports.pause({ milliseconds: CLI_LOGIN_TIMEOUT_MILLISECONDS, signal: killTimer.signal }).then(
    () => child.kill(),
    () => undefined,
  );
  await signInWithRole({ page, authorizationAddress: await opening, role });
  const status = await finished;
  killTimer.abort();
  await killing;
  return { status, output: output.join('') };
}
