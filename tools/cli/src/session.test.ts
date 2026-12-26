import { HTTP_OK_STATUS_CODE, KeychainWriteOutcome, LockState, systemClock } from '@akasha/core';
import {
  REQUEST_TIMEOUT_MILLISECONDS,
  TOKEN_REQUEST_TIMEOUT_MILLISECONDS,
  providerFetcherOf,
  RATE_LIMIT_BACKOFF,
  type Fetcher,
  oauthClientOf,
} from '@akasha/client';
import { brainConnectionOf } from '../test/adapters/brain-connection';
import { beforeEach, describe, expect, it } from 'vitest';
import { ACCESS_LIFETIME_SECONDS, createFakeAuthServer, CLIENT_IDENTIFIER, ORIGIN } from '../test/fakes/fake-auth-server';
import { createFakeKeychain } from '../test/fakes/fake-keychain';
import { createFakeSessionLog } from '../test/fakes/fake-session-log';
import { SESSION_LOCK_TIMEOUT_MILLISECONDS } from './auth-constants';
import { createSerialLock } from '../test/fakes/fake-session-lock';
import { createTemporaryLock } from '../test/adapters/temporary-lock';
import {
  hasEnvironmentToken,
  hasSession,
  keychainServiceOfEnvironment,
  openProgramOfEnvironment,
  openSession,
  originOfEnvironment,
  sessionFromEnvironment,
} from './session';
import type { SessionLock } from '@akasha/core';
import { fakeRandom } from '../test/fakes/fake-random';
import { fakeEnvironmentOf } from '../test/fakes/fake-environment';

const HOST = 'akasha.example';
const NO_PAUSE = async (): Promise<void> => undefined;
const MINUTE_MILLISECONDS = 60_000;
const INITIAL_REFRESH_TOKEN = 'refresh-0';

function signedInKeychain() {
  const keychain = createFakeKeychain();
  keychain.items.set(HOST, { url: ORIGIN, clientId: CLIENT_IDENTIFIER, refreshToken: INITIAL_REFRESH_TOKEN });
  return keychain;
}

let lock: SessionLock;

beforeEach(async () => {
  lock = createSerialLock();
});

describe('session', () => {
  it('uses AKASHA_TOKEN as is and never touches the keychain', async () => {
    const keychain = createFakeKeychain();
    const environment = fakeEnvironmentOf({ values: { AKASHA_URL: `${ORIGIN}/mcp`, AKASHA_TOKEN: 'ci-token' } });
    const { session } = await openSession({
      oauthClient: oauthClientOf(),
      clock: systemClock.now,
      lock,
      environment,
      origin: ORIGIN,
      keychain,
      fetcher: createFakeAuthServer().fetcher,
    });
    expect(hasEnvironmentToken({ environment })).toBe(true);
    expect(session).toEqual({ serverUrl: `${ORIGIN}/mcp`, token: 'ci-token' });
    expect(keychain.events).toEqual([]);
  });

  it('never derives a session for a plain http address, so the token is not sent in clear', () => {
    const environment = fakeEnvironmentOf({ values: { AKASHA_URL: 'http://akasha.example/mcp', AKASHA_TOKEN: 'ci-token' } });
    expect(() => originOfEnvironment({ environment, oauthClient: oauthClientOf() })).toThrow('https');
    expect(() => sessionFromEnvironment({ environment, oauthClient: oauthClientOf() })).toThrow('https');
  });

  it.each([ORIGIN, `${ORIGIN}/mcp`, `${ORIGIN}/mcp/`])('derives the MCP address from AKASHA_URL given as %s', async (address) => {
    const environment = fakeEnvironmentOf({ values: { AKASHA_URL: address, AKASHA_TOKEN: 'ci-token' } });
    const { session } = await openSession({
      oauthClient: oauthClientOf(),
      clock: systemClock.now,
      lock,
      environment,
      origin: originOfEnvironment({ environment, oauthClient: oauthClientOf() }),
      keychain: createFakeKeychain(),
      fetcher: createFakeAuthServer().fetcher,
    });
    expect(session.serverUrl).toBe(`${ORIGIN}/mcp`);
    expect(originOfEnvironment({ environment, oauthClient: oauthClientOf() })).toBe(ORIGIN);
  });

  it('tells the person to sign in when the keychain has no item', async () => {
    await expect(
      openSession({
        oauthClient: oauthClientOf(),
        clock: systemClock.now,
        lock,
        environment: fakeEnvironmentOf({ values: {} }),
        origin: ORIGIN,
        keychain: createFakeKeychain(),
        fetcher: createFakeAuthServer().fetcher,
      }),
    ).rejects.toThrow('akasha login');
  });

  it('refreshes at open, keeps the access token in memory and saves the rotated refresh token', async () => {
    const server = createFakeAuthServer();
    server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
    const keychain = signedInKeychain();
    const { session } = await openSession({
      oauthClient: oauthClientOf(),
      clock: systemClock.now,
      lock,
      environment: fakeEnvironmentOf({ values: {} }),
      origin: ORIGIN,
      keychain,
      fetcher: server.fetcher,
    });
    expect(session.serverUrl).toBe(`${ORIGIN}/mcp`);
    expect(session.token).toBe('access-1');
    expect(keychain.items.get(HOST)?.refreshToken).toBe('refresh-1');
    expect(JSON.stringify([...keychain.items.values()])).not.toContain('access-1');
  });

  it('refreshes before the access token expires', async () => {
    const server = createFakeAuthServer();
    server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
    let now = 0;
    const { session, fetcher } = await openSession({
      oauthClient: oauthClientOf(),
      lock,
      environment: fakeEnvironmentOf({ values: {} }),
      origin: ORIGIN,
      keychain: signedInKeychain(),
      fetcher: server.fetcher,
      clock: () => now,
    });
    await brainConnectionOf({ session, fetcher }).callToolText({ name: 'status', toolArguments: {} });
    now = ACCESS_LIFETIME_SECONDS * 1000 - MINUTE_MILLISECONDS / 2;
    await brainConnectionOf({ session, fetcher }).callToolText({ name: 'status', toolArguments: {} });
    const mcpAuthorizations = server.requests.filter(({ path }) => path === '/mcp').map(({ authorization }) => authorization);
    expect(mcpAuthorizations).toEqual(['Bearer access-1', 'Bearer access-2']);
    expect(server.requests.filter(({ path }) => path === '/token')).toHaveLength(2);
  });

  it('refreshes once and retries when the server answers 401', async () => {
    const server = createFakeAuthServer();
    server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
    const { session, fetcher } = await openSession({
      oauthClient: oauthClientOf(),
      clock: systemClock.now,
      lock,
      environment: fakeEnvironmentOf({ values: {} }),
      origin: ORIGIN,
      keychain: signedInKeychain(),
      fetcher: server.fetcher,
    });
    server.revokeAccessTokens();
    const text = await brainConnectionOf({ session, fetcher }).callToolText({ name: 'status', toolArguments: {} });
    expect(text).toContain('untrusted_content');
    const mcpAuthorizations = server.requests.filter(({ path }) => path === '/mcp').map(({ authorization }) => authorization);
    expect(mcpAuthorizations).toEqual(['Bearer access-1', 'Bearer access-2']);
  });

  it('gives up with the expiry error when the retry is still refused', async () => {
    const server = createFakeAuthServer();
    server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
    const { session, fetcher } = await openSession({
      oauthClient: oauthClientOf(),
      clock: systemClock.now,
      lock,
      environment: fakeEnvironmentOf({ values: {} }),
      origin: ORIGIN,
      keychain: signedInKeychain(),
      fetcher: server.fetcher,
    });
    server.rejectAccessTokens();
    await expect(brainConnectionOf({ session, fetcher }).callToolText({ name: 'status', toolArguments: {} })).rejects.toThrow(
      'akasha login',
    );
    expect(server.requests.filter(({ path }) => path === '/token')).toHaveLength(2);
  });

  it('saves the new refresh token before it drops the old one', async () => {
    const server = createFakeAuthServer();
    server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
    const keychain = signedInKeychain();
    await openSession({
      oauthClient: oauthClientOf(),
      clock: systemClock.now,
      lock,
      environment: fakeEnvironmentOf({ values: {} }),
      origin: ORIGIN,
      keychain,
      fetcher: server.fetcher,
    });
    expect(keychain.events).toEqual(['write:refresh-1']);
    expect(keychain.items.get(HOST)?.refreshToken).toBe(server.latestRefreshToken());
  });

  it('stops when the new refresh token cannot be saved', async () => {
    const server = createFakeAuthServer();
    server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
    const keychain = createFakeKeychain({ failWrites: true });
    keychain.items.set(HOST, { url: ORIGIN, clientId: CLIENT_IDENTIFIER, refreshToken: INITIAL_REFRESH_TOKEN });
    await expect(
      openSession({
        oauthClient: oauthClientOf(),
        clock: systemClock.now,
        lock,
        environment: fakeEnvironmentOf({ values: {} }),
        origin: ORIGIN,
        keychain,
        fetcher: server.fetcher,
      }),
    ).rejects.toThrow('akasha login');
    expect(server.requests.filter(({ path }) => path === '/mcp')).toEqual([]);
  });

  it('reports a token endpoint that is busy as a failure, not as an ended session', async () => {
    const server = createFakeAuthServer();
    server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
    const busy: Fetcher = async (input, init) =>
      String(input).endsWith('/token') ? new Response('busy', { status: 503 }) : server.fetcher(input, init);
    const failure = openSession({
      oauthClient: oauthClientOf(),
      clock: systemClock.now,
      lock,
      environment: fakeEnvironmentOf({ values: {} }),
      origin: ORIGIN,
      keychain: signedInKeychain(),
      fetcher: busy,
    });
    await expect(failure).rejects.toThrow('503');
    await expect(failure).rejects.not.toThrow('akasha login');
  });

  it('says to sign in again when the server refuses the saved refresh token', async () => {
    const server = createFakeAuthServer();
    server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
    const keychain = signedInKeychain();
    await openSession({
      oauthClient: oauthClientOf(),
      clock: systemClock.now,
      lock,
      environment: fakeEnvironmentOf({ values: {} }),
      origin: ORIGIN,
      keychain,
      fetcher: server.fetcher,
    });
    keychain.items.set(HOST, { url: ORIGIN, clientId: CLIENT_IDENTIFIER, refreshToken: INITIAL_REFRESH_TOKEN });
    await expect(
      openSession({
        oauthClient: oauthClientOf(),
        clock: systemClock.now,
        lock,
        environment: fakeEnvironmentOf({ values: {} }),
        origin: ORIGIN,
        keychain,
        fetcher: server.fetcher,
      }),
    ).rejects.toThrow('akasha login');
  });

  it('shares one refresh among concurrent calls so the rotating token is used once', async () => {
    const server = createFakeAuthServer();
    server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
    const { session, fetcher } = await openSession({
      oauthClient: oauthClientOf(),
      clock: systemClock.now,
      lock,
      environment: fakeEnvironmentOf({ values: {} }),
      origin: ORIGIN,
      keychain: signedInKeychain(),
      fetcher: server.fetcher,
    });
    server.revokeAccessTokens();
    await Promise.all([1, 2, 3].map(() => brainConnectionOf({ session, fetcher }).callToolText({ name: 'status', toolArguments: {} })));
    expect(server.requests.filter(({ path }) => path === '/token')).toHaveLength(2);
  });

  describe.each([
    { name: 'the file lock', createLock: () => createTemporaryLock({ clock: systemClock.now, random: fakeRandom }) },
    { name: 'a serialized lock', createLock: async () => createSerialLock() },
  ])('two processes on $name', ({ createLock }) => {
    beforeEach(async () => {
      lock = await createLock();
    });

    it('lets two processes open a session at once without either one reusing the rotated refresh token', async () => {
      const server = createFakeAuthServer();
      server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
      const keychain = signedInKeychain();
      const sessions = await Promise.all(
        [1, 2].map(() =>
          openSession({
            oauthClient: oauthClientOf(),
            clock: systemClock.now,
            lock,
            environment: fakeEnvironmentOf({ values: {} }),
            origin: ORIGIN,
            keychain,
            fetcher: server.fetcher,
          }),
        ),
      );
      expect(server.isGrantRevoked()).toBe(false);
      expect(new Set(sessions.map(({ session }) => session.token)).size).toBe(2);
      expect(keychain.items.get(HOST)?.refreshToken).toBe(server.latestRefreshToken());
    });

    it('keeps the grant alive when two processes refresh after their access tokens expire', async () => {
      const server = createFakeAuthServer();
      server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
      const keychain = signedInKeychain();
      const opened = await Promise.all(
        [1, 2].map(() =>
          openSession({
            oauthClient: oauthClientOf(),
            clock: systemClock.now,
            lock,
            environment: fakeEnvironmentOf({ values: {} }),
            origin: ORIGIN,
            keychain,
            fetcher: server.fetcher,
          }),
        ),
      );
      server.revokeAccessTokens();
      const texts = await Promise.all(
        opened.map(({ session, fetcher }) => brainConnectionOf({ session, fetcher }).callToolText({ name: 'status', toolArguments: {} })),
      );
      expect(texts.every((text) => text.includes('untrusted_content'))).toBe(true);
      expect(server.isGrantRevoked()).toBe(false);
      expect(keychain.items.get(HOST)?.refreshToken).toBe(server.latestRefreshToken());
    });
  });
});

describe('whether a session exists', () => {
  const ENVIRONMENT_TOKEN = fakeEnvironmentOf({ values: { AKASHA_URL: ORIGIN, AKASHA_TOKEN: 'token' } });

  it('is true with a token in the environment, without reading the keychain', async () => {
    const keychain = createFakeKeychain();
    expect(await hasSession({ environment: ENVIRONMENT_TOKEN, origin: ORIGIN, keychain })).toBe(true);
    expect(keychain.events).toEqual([]);
  });

  it('is true when the keychain holds the refresh token of the origin', async () => {
    expect(await hasSession({ environment: fakeEnvironmentOf({ values: {} }), origin: ORIGIN, keychain: signedInKeychain() })).toBe(true);
  });

  it('is false with no token in the environment and nothing in the keychain', async () => {
    expect(await hasSession({ environment: fakeEnvironmentOf({ values: {} }), origin: ORIGIN, keychain: createFakeKeychain() })).toBe(
      false,
    );
  });
});

describe('session attempts log and lost responses', () => {
  it('logs each refresh with its answer and keychain outcome, never the token', async () => {
    const server = createFakeAuthServer();
    server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
    const attempts = createFakeSessionLog({ clock: systemClock, pid: process.pid, command: 'login' });
    await openSession({
      oauthClient: oauthClientOf(),
      clock: systemClock.now,
      lock,
      environment: fakeEnvironmentOf({ values: {} }),
      origin: ORIGIN,
      keychain: signedInKeychain(),
      fetcher: server.fetcher,
      attempts,
    });
    expect(attempts.entries).toEqual([
      expect.objectContaining({ answer: HTTP_OK_STATUS_CODE, keychainWrite: KeychainWriteOutcome.Ok, lockState: LockState.Held }),
    ]);
    expect(JSON.stringify(attempts.entries)).not.toContain('refresh-');
  });

  it('retries a refresh that timed out before the server got it, once, with the same token', async () => {
    const server = createFakeAuthServer();
    server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
    const keychain = signedInKeychain();
    await openSession({
      oauthClient: oauthClientOf(),
      clock: systemClock.now,
      lock,
      environment: fakeEnvironmentOf({ values: {} }),
      origin: ORIGIN,
      keychain,
      fetcher: timingOutOnce({ inner: server.fetcher, delivered: false }),
    });
    expect(server.requests.filter(({ path }) => path === '/token').map(({ form }) => form.refresh_token)).toEqual([INITIAL_REFRESH_TOKEN]);
    expect(keychain.items.get(HOST)?.refreshToken).toBe(server.latestRefreshToken());
  });

  it('retries a timed out refresh once even when the provider fetch wraps the timeout', async () => {
    const server = createFakeAuthServer();
    server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
    const keychain = signedInKeychain();
    await openSession({
      oauthClient: oauthClientOf(),
      clock: systemClock.now,
      lock,
      environment: fakeEnvironmentOf({ values: {} }),
      origin: ORIGIN,
      keychain,
      fetcher: providerFetcherOf({
        backoff: RATE_LIMIT_BACKOFF,
        clock: systemClock.now,
        jitter: () => 0,
        fetcher: timingOutOnce({ inner: server.fetcher, delivered: false }),
        pause: NO_PAUSE,
      }),
    });
    expect(server.requests.filter(({ path }) => path === '/token').map(({ form }) => form.refresh_token)).toEqual([INITIAL_REFRESH_TOKEN]);
    expect(keychain.items.get(HOST)?.refreshToken).toBe(server.latestRefreshToken());
  });

  it('still says the session may have been rotated when the provider fetch wraps a lost response', async () => {
    const server = createFakeAuthServer();
    server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
    const lost = openSession({
      oauthClient: oauthClientOf(),
      clock: systemClock.now,
      lock,
      environment: fakeEnvironmentOf({ values: {} }),
      origin: ORIGIN,
      keychain: signedInKeychain(),
      fetcher: providerFetcherOf({
        backoff: RATE_LIMIT_BACKOFF,
        clock: systemClock.now,
        jitter: () => 0,
        fetcher: timingOutOnce({ inner: server.fetcher, delivered: true }),
        pause: NO_PAUSE,
      }),
    });
    await expect(lost).rejects.toThrow('lost response');
  });

  it('says the session may have been rotated by a lost response when the retry is refused', async () => {
    const server = createFakeAuthServer();
    server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
    const keychain = signedInKeychain();
    const lost = openSession({
      oauthClient: oauthClientOf(),
      clock: systemClock.now,
      lock,
      environment: fakeEnvironmentOf({ values: {} }),
      origin: ORIGIN,
      keychain,
      fetcher: timingOutOnce({ inner: server.fetcher, delivered: true }),
    });
    await expect(lost).rejects.toThrow('lost response');
    await expect(lost).rejects.toThrow('akasha login');
  });

  it('gives the token request more time than the default request and the lock more than two attempts', () => {
    expect(TOKEN_REQUEST_TIMEOUT_MILLISECONDS).toBeGreaterThan(REQUEST_TIMEOUT_MILLISECONDS);
    expect(SESSION_LOCK_TIMEOUT_MILLISECONDS).toBeGreaterThan(2 * TOKEN_REQUEST_TIMEOUT_MILLISECONDS);
  });
});

function timingOutOnce({ inner, delivered }: { inner: Fetcher; delivered: boolean }): Fetcher {
  let isFirst = true;
  return async (input, init) => {
    const isTokenRequest = String(input).endsWith('/token');
    if (!isTokenRequest || !isFirst) return inner(input, init);
    isFirst = false;
    if (delivered) await inner(input, init);
    throw new DOMException('The operation timed out.', 'TimeoutError');
  };
}

describe('test overrides of the environment', () => {
  it('keeps the production keychain service and the system open program unless the environment names others', () => {
    expect(keychainServiceOfEnvironment({ environment: fakeEnvironmentOf({ values: {} }) })).toBe('akasha');
    expect(openProgramOfEnvironment({ environment: fakeEnvironmentOf({ values: {} }) })).toBe('/usr/bin/open');
    expect(keychainServiceOfEnvironment({ environment: fakeEnvironmentOf({ values: { AKASHA_KEYCHAIN_SERVICE: '' } }) })).toBe('akasha');
    expect(keychainServiceOfEnvironment({ environment: fakeEnvironmentOf({ values: { AKASHA_KEYCHAIN_SERVICE: 'akasha-test' } }) })).toBe(
      'akasha-test',
    );
    expect(openProgramOfEnvironment({ environment: fakeEnvironmentOf({ values: { AKASHA_OPEN_PROGRAM: '/usr/bin/true' } }) })).toBe(
      '/usr/bin/true',
    );
  });
});
