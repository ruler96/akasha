import { beforeEach, describe, expect, it } from 'vitest';
import { ACCESS_LIFETIME_SECONDS, createFakeAuthServer, CLIENT_IDENTIFIER, ORIGIN } from './fake-auth-server';
import { createFakeKeychain } from './fake-keychain';
import { createTemporaryLock } from './fake-session-lock';
import { callToolText } from './protocol-client';
import {
  hasEnvironmentToken,
  keychainServiceOfEnvironment,
  openProgramOfEnvironment,
  openSession,
  originOfEnvironment,
  sessionFromEnvironment,
} from './session';
import type { Fetcher } from './protocol-client';
import type { SessionLock } from './session-lock';

const HOST = 'akasha.example';
const MINUTE_MILLISECONDS = 60_000;
const INITIAL_REFRESH_TOKEN = 'refresh-0';

function signedInKeychain() {
  const keychain = createFakeKeychain();
  keychain.items.set(HOST, { url: ORIGIN, clientId: CLIENT_IDENTIFIER, refreshToken: INITIAL_REFRESH_TOKEN });
  return keychain;
}

let lock: SessionLock;

beforeEach(async () => {
  lock = await createTemporaryLock();
});

describe('session', () => {
  it('uses AKASHA_TOKEN as is and never touches the keychain', async () => {
    const keychain = createFakeKeychain();
    const environment = { AKASHA_URL: `${ORIGIN}/mcp`, AKASHA_TOKEN: 'ci-token' };
    const { session } = await openSession({ lock, environment, origin: ORIGIN, keychain, fetcher: createFakeAuthServer().fetcher });
    expect(hasEnvironmentToken({ environment })).toBe(true);
    expect(session).toEqual({ serverUrl: `${ORIGIN}/mcp`, token: 'ci-token' });
    expect(keychain.events).toEqual([]);
  });

  it('never derives a session for a plain http address, so the token is not sent in clear', () => {
    const environment = { AKASHA_URL: 'http://akasha.example/mcp', AKASHA_TOKEN: 'ci-token' };
    expect(() => originOfEnvironment({ environment })).toThrow('https');
    expect(() => sessionFromEnvironment({ environment })).toThrow('https');
  });

  it.each([ORIGIN, `${ORIGIN}/mcp`, `${ORIGIN}/mcp/`])('derives the MCP address from AKASHA_URL given as %s', async (address) => {
    const environment = { AKASHA_URL: address, AKASHA_TOKEN: 'ci-token' };
    const { session } = await openSession({
      lock,
      environment,
      origin: originOfEnvironment({ environment }),
      keychain: createFakeKeychain(),
      fetcher: createFakeAuthServer().fetcher,
    });
    expect(session.serverUrl).toBe(`${ORIGIN}/mcp`);
    expect(originOfEnvironment({ environment })).toBe(ORIGIN);
  });

  it('tells the person to sign in when the keychain has no item', async () => {
    await expect(
      openSession({ lock, environment: {}, origin: ORIGIN, keychain: createFakeKeychain(), fetcher: createFakeAuthServer().fetcher }),
    ).rejects.toThrow('akasha login');
  });

  it('refreshes at open, keeps the access token in memory and saves the rotated refresh token', async () => {
    const server = createFakeAuthServer();
    server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
    const keychain = signedInKeychain();
    const { session } = await openSession({ lock, environment: {}, origin: ORIGIN, keychain, fetcher: server.fetcher });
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
      lock,
      environment: {},
      origin: ORIGIN,
      keychain: signedInKeychain(),
      fetcher: server.fetcher,
      clock: () => now,
    });
    await callToolText({ session, fetcher, name: 'status', toolArguments: {} });
    now = ACCESS_LIFETIME_SECONDS * 1000 - MINUTE_MILLISECONDS / 2;
    await callToolText({ session, fetcher, name: 'status', toolArguments: {} });
    const mcpAuthorizations = server.requests.filter(({ path }) => path === '/mcp').map(({ authorization }) => authorization);
    expect(mcpAuthorizations).toEqual(['Bearer access-1', 'Bearer access-2']);
    expect(server.requests.filter(({ path }) => path === '/token')).toHaveLength(2);
  });

  it('refreshes once and retries when the server answers 401', async () => {
    const server = createFakeAuthServer();
    server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
    const { session, fetcher } = await openSession({
      lock,
      environment: {},
      origin: ORIGIN,
      keychain: signedInKeychain(),
      fetcher: server.fetcher,
    });
    server.revokeAccessTokens();
    const text = await callToolText({ session, fetcher, name: 'status', toolArguments: {} });
    expect(text).toContain('untrusted_content');
    const mcpAuthorizations = server.requests.filter(({ path }) => path === '/mcp').map(({ authorization }) => authorization);
    expect(mcpAuthorizations).toEqual(['Bearer access-1', 'Bearer access-2']);
  });

  it('gives up with the expiry error when the retry is still refused', async () => {
    const server = createFakeAuthServer();
    server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
    const { session, fetcher } = await openSession({
      lock,
      environment: {},
      origin: ORIGIN,
      keychain: signedInKeychain(),
      fetcher: server.fetcher,
    });
    server.rejectAccessTokens();
    await expect(callToolText({ session, fetcher, name: 'status', toolArguments: {} })).rejects.toThrow('akasha login');
    expect(server.requests.filter(({ path }) => path === '/token')).toHaveLength(2);
  });

  it('saves the new refresh token before it drops the old one', async () => {
    const server = createFakeAuthServer();
    server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
    const keychain = signedInKeychain();
    await openSession({ lock, environment: {}, origin: ORIGIN, keychain, fetcher: server.fetcher });
    expect(keychain.events).toEqual(['write:refresh-1']);
    expect(keychain.items.get(HOST)?.refreshToken).toBe(server.latestRefreshToken());
  });

  it('stops when the new refresh token cannot be saved', async () => {
    const server = createFakeAuthServer();
    server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
    const keychain = createFakeKeychain({ failWrites: true });
    keychain.items.set(HOST, { url: ORIGIN, clientId: CLIENT_IDENTIFIER, refreshToken: INITIAL_REFRESH_TOKEN });
    await expect(openSession({ lock, environment: {}, origin: ORIGIN, keychain, fetcher: server.fetcher })).rejects.toThrow('akasha login');
    expect(server.requests.filter(({ path }) => path === '/mcp')).toEqual([]);
  });

  it('reports a token endpoint that is busy as a failure, not as an ended session', async () => {
    const server = createFakeAuthServer();
    server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
    const busy: Fetcher = async (input, init) =>
      String(input).endsWith('/token') ? new Response('busy', { status: 503 }) : server.fetcher(input, init);
    const failure = openSession({ lock, environment: {}, origin: ORIGIN, keychain: signedInKeychain(), fetcher: busy });
    await expect(failure).rejects.toThrow('503');
    await expect(failure).rejects.not.toThrow('akasha login');
  });

  it('says to sign in again when the server refuses the saved refresh token', async () => {
    const server = createFakeAuthServer();
    server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
    const keychain = signedInKeychain();
    await openSession({ lock, environment: {}, origin: ORIGIN, keychain, fetcher: server.fetcher });
    keychain.items.set(HOST, { url: ORIGIN, clientId: CLIENT_IDENTIFIER, refreshToken: INITIAL_REFRESH_TOKEN });
    await expect(openSession({ lock, environment: {}, origin: ORIGIN, keychain, fetcher: server.fetcher })).rejects.toThrow('akasha login');
  });

  it('shares one refresh among concurrent calls so the rotating token is used once', async () => {
    const server = createFakeAuthServer();
    server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
    const { session, fetcher } = await openSession({
      lock,
      environment: {},
      origin: ORIGIN,
      keychain: signedInKeychain(),
      fetcher: server.fetcher,
    });
    server.revokeAccessTokens();
    await Promise.all([1, 2, 3].map(() => callToolText({ session, fetcher, name: 'status', toolArguments: {} })));
    expect(server.requests.filter(({ path }) => path === '/token')).toHaveLength(2);
  });

  it('lets two processes open a session at once without either one reusing the rotated refresh token', async () => {
    const server = createFakeAuthServer();
    server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
    const keychain = signedInKeychain();
    const sessions = await Promise.all(
      [1, 2].map(() => openSession({ lock, environment: {}, origin: ORIGIN, keychain, fetcher: server.fetcher })),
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
      [1, 2].map(() => openSession({ lock, environment: {}, origin: ORIGIN, keychain, fetcher: server.fetcher })),
    );
    server.revokeAccessTokens();
    const texts = await Promise.all(
      opened.map(({ session, fetcher }) => callToolText({ session, fetcher, name: 'status', toolArguments: {} })),
    );
    expect(texts.every((text) => text.includes('untrusted_content'))).toBe(true);
    expect(server.isGrantRevoked()).toBe(false);
    expect(keychain.items.get(HOST)?.refreshToken).toBe(server.latestRefreshToken());
  });
});

describe('test overrides of the environment', () => {
  it('keeps the production keychain service and the system open program unless the environment names others', () => {
    expect(keychainServiceOfEnvironment({ environment: {} })).toBe('akasha');
    expect(openProgramOfEnvironment({ environment: {} })).toBe('/usr/bin/open');
    expect(keychainServiceOfEnvironment({ environment: { AKASHA_KEYCHAIN_SERVICE: '' } })).toBe('akasha');
    expect(keychainServiceOfEnvironment({ environment: { AKASHA_KEYCHAIN_SERVICE: 'akasha-test' } })).toBe('akasha-test');
    expect(openProgramOfEnvironment({ environment: { AKASHA_OPEN_PROGRAM: '/usr/bin/true' } })).toBe('/usr/bin/true');
  });
});
