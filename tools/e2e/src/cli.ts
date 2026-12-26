import type { CliResult } from './types/cli.types';
import { nodeProcessSpawnerOf } from '@akasha/process-adapters';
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

const KEYCHAIN_ITEM_NOT_FOUND_STATUS = 44;
const ADDRESS_PATTERN = /Opening (\S+)/;
const ADDRESS_CAPTURE_INDEX = 1;
const processSpawner = nodeProcessSpawnerOf();

function cliEnvironment({ keychainService }: { keychainService: string }): NodeJS.ProcessEnv {
  const { AKASHA_TOKEN: ignoredToken, ...inherited } = process.env;
  return { ...inherited, AKASHA_URL: SERVER_ORIGIN, AKASHA_KEYCHAIN_SERVICE: keychainService, AKASHA_OPEN_PROGRAM: TRUE_PROGRAM };
}

export function newKeychainService(): string {
  return `${KEYCHAIN_SERVICE_PREFIX}${crypto.randomUUID()}`;
}

export function hasKeychainItem({ keychainService }: { keychainService: string }): boolean {
  const { status } = processSpawner.runSync({ program: SECURITY_PROGRAM, args: ['find-generic-password', '-s', keychainService] });
  return status !== KEYCHAIN_ITEM_NOT_FOUND_STATUS;
}

export function readKeychainSecret({ keychainService }: { keychainService: string }): string {
  const { stdout } = processSpawner.runSync({ program: SECURITY_PROGRAM, args: ['find-generic-password', '-s', keychainService, '-w'] });
  return stdout.trim();
}

export function deleteKeychainItems({ keychainService }: { keychainService: string }): void {
  processSpawner.runSync({ program: SECURITY_PROGRAM, args: ['delete-generic-password', '-s', keychainService] });
}

export function runCli({ args, keychainService }: { args: string[]; keychainService: string }): CliResult {
  const { status, stdout, stderr } = processSpawner.runSync({
    program: TSX_BINARY,
    args: [CLI_ENTRY, ...args],
    env: cliEnvironment({ keychainService }),
  });
  return { status: status === null ? 1 : status, output: `${stdout}${stderr}` };
}

export async function loginWithCli({
  page,
  keychainService,
  role,
}: {
  page: Page;
  keychainService: string;
  role: string;
}): Promise<CliResult> {
  const child = processSpawner.start({
    program: TSX_BINARY,
    args: [CLI_ENTRY, 'login', '--url', SERVER_ORIGIN],
    env: cliEnvironment({ keychainService }),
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
  const timer = setTimeout(() => child.kill(), CLI_LOGIN_TIMEOUT_MILLISECONDS);
  await signInWithRole({ page, authorizationAddress: await opening, role });
  const status = await finished;
  clearTimeout(timer);
  return { status, output: output.join('') };
}
