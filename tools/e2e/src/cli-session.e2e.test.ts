import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentRole } from '@akasha/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enrollPasskey, openBrowser, type SignedInBrowser } from './browser';
import { deleteKeychainItems, hasKeychainItem, loginWithCli, newKeychainService, runCli } from './cli';
import { DIRECTORY_PREFIX } from './constants';
import { createInvite } from './invite';
import { migrateDatabase, AiMode, startServer, type RunningServer } from './server';

const SIGN_IN_TIMEOUT_MILLISECONDS = 300_000;

let directory: string;
let keychainService: string;
let server: RunningServer;
let browser: SignedInBrowser;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), DIRECTORY_PREFIX));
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
  await rm(directory, { recursive: true, force: true });
});

describe.runIf(process.platform === 'darwin')('the CLI session on the real server', () => {
  it('signs in as a public loopback client, keeps the refresh token in the Keychain and whoami reads the owner back', async () => {
    const login = await loginWithCli({ page: browser.page, keychainService, role: AgentRole.Owner });
    expect(login.status, login.output).toBe(0);
    expect(hasKeychainItem({ keychainService })).toBe(true);
    const whoami = runCli({ args: ['whoami'], keychainService });
    expect(whoami.status, whoami.output).toBe(0);
    expect(whoami.output).toContain(`role: ${AgentRole.Owner}`);
  });
});
