import {
  AgentRole,
  HTTP_BAD_REQUEST_STATUS_CODE,
  openAuthorizedSession,
  type Keychain,
  type SessionLock,
  type StoredCredentials,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { obtainToken, ORIGIN_ADDRESS, refreshToken } from './client';
import { primaryOwner } from './owners';
import { testPortsOf } from './test-ports';

const HOST = 'localhost:8787';
const passThroughLock: SessionLock = { run: (work) => work({ waitedMilliseconds: 0, isTakenOver: false }) };

function memoryKeychainOf({ stored }: { stored: StoredCredentials }): Keychain {
  const items = new Map<string, StoredCredentials>([[HOST, stored]]);
  return {
    isAvailable: true,
    read: async ({ host }) => {
      const found = items.get(host);
      return found === undefined ? null : found;
    },
    write: async ({ host, credentials }) => {
      items.set(host, credentials);
    },
    remove: async ({ host }) => {
      items.delete(host);
    },
  };
}

describe('CLI session against the worker', () => {
  it('a refresh token that was already rotated is refused by the server', async () => {
    const { clientId, refresh_token: issuedRefreshToken } = await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner });
    const { oauthClient, workerFetcher } = testPortsOf();
    const credentials = { url: ORIGIN_ADDRESS, clientId, refreshToken: issuedRefreshToken };
    await openAuthorizedSession({
      credentials,
      keychain: memoryKeychainOf({ stored: credentials }),
      lock: passThroughLock,
      transport: { refreshTokens: (input) => oauthClient.refreshTokens({ ...input, fetcher: workerFetcher }) },
      clock: () => 0,
    });
    const reuse = await refreshToken({ clientId, refreshToken: issuedRefreshToken });
    expect(reuse.status).toBe(HTTP_BAD_REQUEST_STATUS_CODE);
  });
});
