import { tmpdir } from 'node:os';
import { AgentRole } from '@akasha/core';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enrollPasskey, openBrowser } from './browser';
import type { SignedInBrowser } from './types/browser.types';
import { deleteKeychainItems, hasKeychainItem, loginWithCli, newKeychainService, readKeychainSecret, runCli } from './cli';
import { DIRECTORY_PREFIX } from './constants';
import { createInvite } from './invite';
import { migrateDatabase, AiMode, startServer } from './server';
import type { RunningServerHandle } from './types/server.types';

const fileSystem = nodeFileSystemOf();

const SIGN_IN_TIMEOUT_MILLISECONDS = 300_000;
const WHOAMI_RUNS = 2;

let directory: string;
let keychainService: string;
let server: RunningServerHandle;
let browser: SignedInBrowser;

beforeAll(async () => {
  directory = await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: DIRECTORY_PREFIX });
  keychainService = newKeychainService();
  migrateDatabase({ directory });
  server = await startServer({ directory, ai: AiMode.Local });
  browser = await openBrowser();
  const mcpAddress = await enrollPasskey({
    page: browser.page,
    inviteAddress: await createInvite({ directory, label: 'e2e cli session owner' }),
  });
  expect(mcpAddress).toBeTruthy();
}, SIGN_IN_TIMEOUT_MILLISECONDS);

afterAll(async () => {
  deleteKeychainItems({ keychainService });
  await browser?.browser.close();
  await server?.stop();
  await fileSystem.removeTree({ path: directory });
});

describe.runIf(process.platform === 'darwin')('the CLI session on the real server', () => {
  it('signs in as a public loopback client, keeps the refresh token in the Keychain and whoami reads the owner back, rotating the token on each use', async () => {
    const login = await loginWithCli({ page: browser.page, keychainService, role: AgentRole.Owner });
    expect(login.status, login.output).toBe(0);
    expect(hasKeychainItem({ keychainService })).toBe(true);
    const storedAfterLogin = readKeychainSecret({ keychainService });
    const storedAfterWhoami = Array.from({ length: WHOAMI_RUNS }, () => {
      const whoami = runCli({ args: ['whoami'], keychainService });
      expect(whoami.status, whoami.output).toBe(0);
      expect(whoami.output).toContain(`role: ${AgentRole.Owner}`);
      return readKeychainSecret({ keychainService });
    });
    const storedSecrets = [storedAfterLogin, ...storedAfterWhoami];
    const rotations = storedSecrets.filter((secret, index) => index > 0 && secret !== storedSecrets[index - 1]);
    expect(rotations).toHaveLength(WHOAMI_RUNS);
  });
});
