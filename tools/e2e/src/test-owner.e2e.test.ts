import { access, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentRole, RE_ENROLL_USER_NAME, Tool } from '@akasha/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DIRECTORY_PREFIX, INVITE_OPTIONS_STEP, PASSKEY_HOLDER_NAME, TOKEN_FILE_MODE } from './constants';
import { createInvite } from './invite';
import { contentOfCall } from './mcp-client';
import { ADD_DEVICE_REFUSAL, createTestOwner } from './test-owner';
import { migrateDatabase, AiMode, startServer, directoryRowsOf, type RunningServer } from './server';
import { e2ePorts } from './e2e-ports';

const TOKEN_FILE_NAME = 'owner-token';
const PERMISSION_BITS = 0o777;
const OWNER_ID_SQL = 'SELECT id FROM owners ORDER BY id';

let directory: string;
let server: RunningServer;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), DIRECTORY_PREFIX));
  migrateDatabase({ directory, ports: e2ePorts });
  server = await startServer({ directory, ai: AiMode.Local, ports: e2ePorts });
});

afterAll(async () => {
  await server.stop();
  await rm(directory, { recursive: true, force: true });
});

function ownerIdsOf(): string[] {
  return directoryRowsOf<{ id: string }>({ directory, sql: OWNER_ID_SQL, ports: e2ePorts }).map((row) => row.id);
}

describe('a test owner created from an invite with a virtual passkey', () => {
  it('writes an owner access token to a private file that works for the owner role, for a new owner id', async () => {
    const tokenFile = join(directory, TOKEN_FILE_NAME);
    await createTestOwner({
      inviteAddress: await createInvite({ directory, label: 'test owner helper', ports: e2ePorts }),
      tokenFile,
      ports: e2ePorts,
    });
    expect(ownerIdsOf()).toHaveLength(1);
    const accessToken = (await readFile(tokenFile, 'utf8')).trim();
    expect((await stat(tokenFile)).mode & PERMISSION_BITS).toBe(TOKEN_FILE_MODE);
    const status = await contentOfCall<{ role: string }>({ token: accessToken, name: Tool.Status, args: {}, ports: e2ePorts });
    expect(status.role).toBe(AgentRole.Owner);
  });

  it('the server answers an add-device invite with the re-enroll name, never the requested one', async () => {
    const [existingOwnerId] = ownerIdsOf();
    if (existingOwnerId === undefined) throw new Error('No owner to add a device to');
    const inviteAddress = await createInvite({ directory, label: 'echo check', ownerId: existingOwnerId, ports: e2ePorts });
    const response = await fetch(`${inviteAddress}/${INVITE_OPTIONS_STEP}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: new URL(inviteAddress).origin },
      body: JSON.stringify({ displayName: PASSKEY_HOLDER_NAME }),
    });
    const options = (await response.json()) as { user: { name: string } };
    expect(options.user.name).toBe(RE_ENROLL_USER_NAME);
  });

  it('refuses an add-device invite before any passkey is enrolled and writes no token file', async () => {
    const [existingOwnerId] = ownerIdsOf();
    if (existingOwnerId === undefined) throw new Error('No owner to add a device to');
    const tokenFile = join(directory, 'add-device-token');
    const inviteAddress = await createInvite({ directory, label: 'add a device', ownerId: existingOwnerId, ports: e2ePorts });
    await expect(createTestOwner({ inviteAddress, tokenFile, ports: e2ePorts })).rejects.toThrow(ADD_DEVICE_REFUSAL);
    await expect(access(tokenFile)).rejects.toThrow();
    expect(ownerIdsOf()).toEqual([existingOwnerId]);
  });
});
