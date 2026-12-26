import { testWorker } from './adapters/test-worker';
import { type Fetcher, oauthClientOf } from '@akasha/client';
import { AgentRole, HTTP_BAD_REQUEST_STATUS_CODE } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { createFakeKeychain } from '../../../tools/cli/test/fakes/fake-keychain';
import { authorizedSession } from '../../../tools/cli/src/session';
import type { SessionLock } from '@akasha/core';
import { nextClientAddress, obtainToken, ORIGIN_ADDRESS, refreshToken } from './client';
import { primaryOwner } from './owners';

const HOST = 'localhost:8787';
const passThroughLock: SessionLock = { run: (work) => work({ waitedMilliseconds: 0, isTakenOver: false }) };

const workerFetcher: Fetcher = (input, init) => {
  const headers = new Headers(init?.headers);
  headers.set('cf-connecting-ip', nextClientAddress());
  headers.set('host', HOST);
  return testWorker.fetch(String(input), { ...init, headers });
};

describe('CLI session against the worker', () => {
  it('a refresh token that was already rotated is refused by the server', async () => {
    const { clientId, refresh_token: issuedRefreshToken } = await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner });
    const keychain = createFakeKeychain();
    const credentials = { url: ORIGIN_ADDRESS, clientId, refreshToken: issuedRefreshToken };
    keychain.items.set(HOST, credentials);
    await authorizedSession({
      credentials,
      keychain,
      lock: passThroughLock,
      oauthClient: oauthClientOf(),
      fetcher: workerFetcher,
      clock: () => 0,
    });
    const reuse = await refreshToken({ clientId, refreshToken: issuedRefreshToken });
    expect(reuse.status).toBe(HTTP_BAD_REQUEST_STATUS_CODE);
  });
});
