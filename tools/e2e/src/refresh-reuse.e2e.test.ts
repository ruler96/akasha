import { tmpdir } from 'node:os';
import { AgentRole, HTTP_BAD_REQUEST_STATUS_CODE } from '@akasha/core';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enrollPasskey, openBrowser } from './browser';
import type { SignedInBrowser } from './types/browser.types';
import { DIRECTORY_PREFIX } from './constants';
import { createInvite } from './invite';
import { connect, presentRefreshToken, refresh } from './oauth';
import type { Connection } from './types/oauth.types';
import { migrateDatabase, AiMode, startServer } from './server';
import type { RunningServerHandle } from './types/server.types';

const fileSystem = nodeFileSystemOf();

const INVALID_GRANT = 'invalid_grant';

let directory: string;
let server: RunningServerHandle;
let browser: SignedInBrowser;
let owner: Connection;

beforeAll(async () => {
  directory = await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: DIRECTORY_PREFIX });
  migrateDatabase({ directory });
  server = await startServer({ directory, ai: AiMode.Local });
  browser = await openBrowser();
  const mcpAddress = await enrollPasskey({
    page: browser.page,
    inviteAddress: await createInvite({ directory, label: 'e2e refresh reuse owner' }),
  });
  expect(mcpAddress).toBeTruthy();
  owner = await connect({ page: browser.page, role: AgentRole.Owner });
}, 300_000);

afterAll(async () => {
  await browser?.browser.close();
  await server?.stop();
  await fileSystem.removeTree({ path: directory });
});

describe('replaying a spent refresh token on the real server', () => {
  it('refuses the replay with invalid_grant and revokes the grant, so the newest refresh token stops working', async () => {
    const first = await refresh({ connection: owner });
    const newest = await refresh({ connection: first });
    const replay = await presentRefreshToken({ connection: first, refreshToken: first.refreshToken });
    expect(replay).toEqual({ status: HTTP_BAD_REQUEST_STATUS_CODE, error: INVALID_GRANT });
    const afterRevocation = await presentRefreshToken({ connection: newest, refreshToken: newest.refreshToken });
    expect(afterRevocation).toEqual({ status: HTTP_BAD_REQUEST_STATUS_CODE, error: INVALID_GRANT });
  });
});
