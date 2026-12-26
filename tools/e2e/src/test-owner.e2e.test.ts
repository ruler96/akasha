import { stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentRole, RE_ENROLL_USER_NAME, SymlinkPolicy, Tool } from '@akasha/core';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DIRECTORY_PREFIX, INVITE_OPTIONS_STEP, PASSKEY_HOLDER_NAME, TOKEN_FILE_MODE } from './constants';
import { createInvite } from './invite';
import { contentOfCall } from './mcp-client';
import { ADD_DEVICE_REFUSAL, createTestOwner } from './test-owner';
import { e2ePortsOf } from './e2e-ports';
import { migrateDatabase, AiMode, startServer } from './server';
import type { RunningServerHandle } from './types/server.types';

const fileSystem = nodeFileSystemOf();

const TOKEN_FILE_NAME = 'owner-token';
const PERMISSION_BITS = 0o777;

let directory: string;
let server: RunningServerHandle;

beforeAll(async () => {
  directory = await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: DIRECTORY_PREFIX });
  migrateDatabase({ directory });
  server = await startServer({ directory, ai: AiMode.Local });
});

afterAll(async () => {
  await server.stop();
  await fileSystem.removeTree({ path: directory });
});

function ownerIdsOf(): string[] {
  return e2ePortsOf({ directory }).directoryInspection.storedOwnerIds();
}

describe('a test owner created from an invite with a virtual passkey', () => {
  it('writes an owner access token to a private file that works for the owner role, for a new owner id', async () => {
    const tokenFile = join(directory, TOKEN_FILE_NAME);
    await createTestOwner({ inviteAddress: await createInvite({ directory, label: 'test owner helper' }), tokenFile });
    expect(ownerIdsOf()).toHaveLength(1);
    const accessToken = (await fileSystem.readText({ path: tokenFile, symlinkPolicy: SymlinkPolicy.Follow })).trim();
    expect((await stat(tokenFile)).mode & PERMISSION_BITS).toBe(TOKEN_FILE_MODE);
    const status = await contentOfCall<{ role: string }>({ token: accessToken, name: Tool.Status, args: {} });
    expect(status.role).toBe(AgentRole.Owner);
  });

  it('the server answers an add-device invite with the re-enroll name, never the requested one', async () => {
    const [existingOwnerId] = ownerIdsOf();
    if (existingOwnerId === undefined) throw new Error('No owner to add a device to');
    const inviteAddress = await createInvite({ directory, label: 'echo check', ownerId: existingOwnerId });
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
    const inviteAddress = await createInvite({ directory, label: 'add a device', ownerId: existingOwnerId });
    await expect(createTestOwner({ inviteAddress, tokenFile })).rejects.toThrow(ADD_DEVICE_REFUSAL);
    expect(await fileSystem.existsOf({ path: tokenFile })).toBe(false);
    expect(ownerIdsOf()).toEqual([existingOwnerId]);
  });
});
