import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentRole, Tool } from '@akasha/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DIRECTORY_PREFIX, TOKEN_FILE_MODE } from './constants';
import { createInvite } from './invite';
import { contentOfCall } from './mcp-client';
import { createTestOwner } from './test-owner';
import { migrateDatabase, AiMode, startServer, type RunningServer } from './server';

const TOKEN_FILE_NAME = 'owner-token';
const PERMISSION_BITS = 0o777;

let directory: string;
let server: RunningServer;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), DIRECTORY_PREFIX));
  migrateDatabase({ directory });
  server = await startServer({ directory, ai: AiMode.Local });
});

afterAll(async () => {
  await server.stop();
  await rm(directory, { recursive: true, force: true });
});

describe('a test owner created from an invite with a virtual passkey', () => {
  it('writes an owner access token to a private file that works for the owner role', async () => {
    const tokenFile = join(directory, TOKEN_FILE_NAME);
    await createTestOwner({ inviteAddress: await createInvite({ directory, label: 'test owner helper' }), tokenFile });
    const accessToken = (await readFile(tokenFile, 'utf8')).trim();
    expect((await stat(tokenFile)).mode & PERMISSION_BITS).toBe(TOKEN_FILE_MODE);
    const status = await contentOfCall<{ role: string }>({ token: accessToken, name: Tool.Status, args: {} });
    expect(status.role).toBe(AgentRole.Owner);
  });
});
