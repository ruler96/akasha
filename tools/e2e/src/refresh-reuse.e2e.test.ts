import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentRole } from '@akasha/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enrollPasskey, openBrowser, type SignedInBrowser } from './browser';
import { DIRECTORY_PREFIX } from './constants';
import { createInvite } from './invite';
import { connect, presentRefreshToken, refresh, type Connection } from './oauth';
import { migrateDatabase, AiMode, startServer, type RunningServer } from './server';
import { e2ePorts } from './e2e-ports';

const INVALID_GRANT = 'invalid_grant';
const STATUS_BAD_REQUEST = 400;

let directory: string;
let server: RunningServer;
let browser: SignedInBrowser;
let owner: Connection;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), DIRECTORY_PREFIX));
  migrateDatabase({ directory, ports: e2ePorts });
  server = await startServer({ directory, ai: AiMode.Local, ports: e2ePorts });
  browser = await openBrowser();
  const mcpAddress = await enrollPasskey({
    page: browser.page,
    inviteAddress: await createInvite({ directory, label: 'e2e refresh reuse owner', ports: e2ePorts }),
  });
  expect(mcpAddress).toBeTruthy();
  owner = await connect({ page: browser.page, role: AgentRole.Owner, ports: e2ePorts });
}, 300_000);

afterAll(async () => {
  await browser?.browser.close();
  await server?.stop();
  await rm(directory, { recursive: true, force: true });
});

describe('replaying a spent refresh token on the real server', () => {
  it('refuses the replay with invalid_grant and revokes the grant, so the newest refresh token stops working', async () => {
    const first = await refresh({ connection: owner, ports: e2ePorts });
    const newest = await refresh({ connection: first, ports: e2ePorts });
    const replay = await presentRefreshToken({ connection: first, refreshToken: first.refreshToken, ports: e2ePorts });
    expect(replay).toEqual({ status: STATUS_BAD_REQUEST, error: INVALID_GRANT });
    const afterRevocation = await presentRefreshToken({ connection: newest, refreshToken: newest.refreshToken, ports: e2ePorts });
    expect(afterRevocation).toEqual({ status: STATUS_BAD_REQUEST, error: INVALID_GRANT });
  });
});
