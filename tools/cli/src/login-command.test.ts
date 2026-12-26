import { DEFAULT_LOCALE, PORTUGUESE_LOCALE, systemClock } from '@akasha/core';
import { oauthClientOf } from './cli-adapters';
import { describe, expect, it } from 'vitest';
import { fakeRandom } from '../test/fakes/fake-random';
import { SHA256_RECORD_DIGEST } from '../test/fakes/sha256-record-digest';
import { AUTHORIZATION_CODE, CLIENT_IDENTIFIER, createFakeAuthServer, ORIGIN } from '../test/fakes/fake-auth-server';
import { createFakeKeychain } from '../test/fakes/fake-keychain';
import { createSerialLock } from '../test/fakes/fake-session-lock';
import { parseLoginCommandLine, runLogin, runLogout } from './login-command';
import { callbackServerStarterOf } from './callback-server';
import { nodeLoopbackListener } from '@akasha/loopback-listener-adapters';

const startCallbackServer = callbackServerStarterOf({ listen: nodeLoopbackListener() });
import type { SessionLock } from '@akasha/core';

const HOST = 'akasha.example';
const SHORT_TIMEOUT_MILLISECONDS = 100;

function browserThat({ server, wrongStateFirst = false }: { server: ReturnType<typeof createFakeAuthServer>; wrongStateFirst?: boolean }) {
  const opened: string[] = [];
  const openBrowser = async ({ address }: { address: string }): Promise<void> => {
    opened.push(address);
    const { redirectUri, state } = server.authorize({ address });
    if (wrongStateFirst) await fetch(`${redirectUri}?state=wrong&code=stolen`);
    await fetch(`${redirectUri}?state=${state}&code=${AUTHORIZATION_CODE}`);
  };
  return { opened, openBrowser };
}

describe('login', () => {
  it('registers a public client on a loopback redirect, signs in and stores only the refresh token in the keychain', async () => {
    const server = createFakeAuthServer();
    const keychain = createFakeKeychain();
    const { opened, openBrowser } = browserThat({ server });
    const lines: string[] = [];
    await runLogin({
      oauthClient: oauthClientOf(),
      random: fakeRandom,
      digest: SHA256_RECORD_DIGEST,
      locale: DEFAULT_LOCALE,
      startCallback: startCallbackServer,
      lock: createSerialLock(),
      url: ORIGIN,
      keychain,
      fetcher: server.fetcher,
      openBrowser,
      announce: (line) => lines.push(line),
    });
    const [registration] = server.registrations;
    expect(registration?.client_name).toBe('akasha CLI');
    expect(registration?.token_endpoint_auth_method).toBe('none');
    expect(registration?.redirect_uris).toEqual([expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+\/callback$/)]);
    const [address] = opened;
    const parsed = new URL(address === undefined ? '' : address);
    expect(parsed.origin + parsed.pathname).toBe(`${ORIGIN}/authorize`);
    expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');
    expect(parsed.searchParams.get('resource')).toBe(`${ORIGIN}/mcp`);
    expect(parsed.searchParams.get('client_id')).toBe(CLIENT_IDENTIFIER);
    expect(keychain.items.get(HOST)).toEqual({ url: ORIGIN, clientId: CLIENT_IDENTIFIER, refreshToken: server.latestRefreshToken() });
    expect(lines.join('\n')).not.toContain(server.latestRefreshToken());
    expect(lines.join('\n')).not.toContain('access-1');
  });

  it('signs in against the origin when the address is the MCP address', async () => {
    const server = createFakeAuthServer();
    const keychain = createFakeKeychain();
    const { opened, openBrowser } = browserThat({ server });
    await runLogin({
      oauthClient: oauthClientOf(),
      random: fakeRandom,
      digest: SHA256_RECORD_DIGEST,
      locale: DEFAULT_LOCALE,
      startCallback: startCallbackServer,
      lock: createSerialLock(),
      url: `${ORIGIN}/mcp`,
      keychain,
      fetcher: server.fetcher,
      openBrowser,
      announce: () => undefined,
    });
    expect(new URL(opened[0] === undefined ? '' : opened[0]).origin).toBe(ORIGIN);
    expect(keychain.items.get(HOST)).toMatchObject({ url: ORIGIN });
  });

  it('ignores a callback with the wrong state and still completes with the right one', async () => {
    const server = createFakeAuthServer();
    const keychain = createFakeKeychain();
    await runLogin({
      oauthClient: oauthClientOf(),
      random: fakeRandom,
      digest: SHA256_RECORD_DIGEST,
      locale: DEFAULT_LOCALE,
      startCallback: startCallbackServer,
      lock: createSerialLock(),
      url: ORIGIN,
      keychain,
      fetcher: server.fetcher,
      openBrowser: browserThat({ server, wrongStateFirst: true }).openBrowser,
      announce: () => undefined,
    });
    expect(keychain.items.has(HOST)).toBe(true);
    expect(server.requests.filter(({ path }) => path === '/token')).toHaveLength(1);
  });

  it('times out without storing anything when the browser never comes back', async () => {
    const server = createFakeAuthServer();
    const keychain = createFakeKeychain();
    await expect(
      runLogin({
        oauthClient: oauthClientOf(),
        random: fakeRandom,
        digest: SHA256_RECORD_DIGEST,
        locale: DEFAULT_LOCALE,
        startCallback: startCallbackServer,
        lock: createSerialLock(),
        url: ORIGIN,
        keychain,
        fetcher: server.fetcher,
        openBrowser: async () => undefined,
        announce: () => undefined,
        timeoutMilliseconds: SHORT_TIMEOUT_MILLISECONDS,
      }),
    ).rejects.toThrow('Sign-in timed out');
    expect(keychain.items.size).toBe(0);
  });

  it('refuses before it opens the browser when the platform has no keychain', async () => {
    const server = createFakeAuthServer();
    const { opened, openBrowser } = browserThat({ server });
    const keychain = { ...createFakeKeychain(), isAvailable: false };
    await expect(
      runLogin({
        oauthClient: oauthClientOf(),
        random: fakeRandom,
        digest: SHA256_RECORD_DIGEST,
        locale: DEFAULT_LOCALE,
        startCallback: startCallbackServer,
        lock: createSerialLock(),
        url: ORIGIN,
        keychain,
        fetcher: server.fetcher,
        openBrowser,
        announce: () => undefined,
      }),
    ).rejects.toThrow('AKASHA_TOKEN');
    expect(opened).toEqual([]);
    expect(server.requests).toEqual([]);
  });

  it('opens its callback listener through the injected start function', async () => {
    const keychain = createFakeKeychain();
    const started: string[] = [];
    await expect(
      runLogin({
        oauthClient: oauthClientOf(),
        random: fakeRandom,
        digest: SHA256_RECORD_DIGEST,
        locale: DEFAULT_LOCALE,
        lock: createSerialLock(),
        url: ORIGIN,
        keychain,
        fetcher: createFakeAuthServer().fetcher,
        openBrowser: async () => undefined,
        announce: () => undefined,
        startCallback: async ({ state }) => {
          started.push(state);
          throw new Error('listener refused');
        },
        timeoutMilliseconds: SHORT_TIMEOUT_MILLISECONDS,
      }),
    ).rejects.toThrow('listener refused');
    expect(started).toHaveLength(1);
  });

  it('refuses a plain http address unless it is loopback', () => {
    expect(() => oauthClientOf().originOfAddress({ address: 'http://akasha.example' })).toThrow('https');
    expect(oauthClientOf().originOfAddress({ address: 'http://localhost:8787/mcp' })).toBe('http://localhost:8787');
    expect(oauthClientOf().originOfAddress({ address: 'https://akasha.example/anything' })).toBe(ORIGIN);
  });

  it('defaults the address and accepts --url', () => {
    expect(parseLoginCommandLine({ argv: ['login'] }).url).toBe('https://akasha.dhyegocalota.com.br');
    expect(parseLoginCommandLine({ argv: ['login', '--url', ORIGIN] }).url).toBe(ORIGIN);
  });
});

describe('logout', () => {
  it('deletes the keychain item and is repeatable', async () => {
    const keychain = createFakeKeychain();
    keychain.items.set(HOST, { url: ORIGIN, clientId: CLIENT_IDENTIFIER, refreshToken: 'refresh-1' });
    await runLogout({ oauthClient: oauthClientOf(), locale: DEFAULT_LOCALE, url: ORIGIN, keychain, announce: () => undefined });
    await runLogout({ oauthClient: oauthClientOf(), locale: DEFAULT_LOCALE, url: ORIGIN, keychain, announce: () => undefined });
    expect(keychain.items.size).toBe(0);
    expect(keychain.events).toEqual(['remove', 'remove']);
  });
});

describe('login under the session lock', () => {
  it('writes the refresh token while holding the session lock', async () => {
    const server = createFakeAuthServer();
    const events: string[] = [];
    const keychain = createFakeKeychain();
    const write = keychain.write;
    keychain.write = async (target) => {
      events.push('write');
      return write(target);
    };
    const lock: SessionLock = {
      run: async (work) => {
        events.push('lock');
        const result = await work({ waitedMilliseconds: 0, isTakenOver: false });
        events.push('unlock');
        return result;
      },
    };
    const { openBrowser } = browserThat({ server });
    await runLogin({
      oauthClient: oauthClientOf(),
      random: fakeRandom,
      digest: SHA256_RECORD_DIGEST,
      locale: DEFAULT_LOCALE,
      lock,
      url: ORIGIN,
      keychain,
      fetcher: server.fetcher,
      openBrowser,
      announce: () => undefined,
      startCallback: startCallbackServer,
    });
    expect(events).toEqual(['lock', 'write', 'unlock']);
  });

  it('reports a browser that cannot open without leaving a sign-in wait unhandled', async () => {
    const server = createFakeAuthServer();
    const openBrowser = async (): Promise<void> => {
      throw new Error('spawn open ENOENT');
    };
    await expect(
      runLogin({
        oauthClient: oauthClientOf(),
        random: fakeRandom,
        digest: SHA256_RECORD_DIGEST,
        locale: DEFAULT_LOCALE,
        startCallback: startCallbackServer,
        lock: createSerialLock(),
        url: ORIGIN,
        keychain: createFakeKeychain(),
        fetcher: server.fetcher,
        openBrowser,
        announce: () => undefined,
        timeoutMilliseconds: SHORT_TIMEOUT_MILLISECONDS,
      }),
    ).rejects.toThrow('spawn open ENOENT');
    await new Promise((resolve) => setTimeout(resolve, SHORT_TIMEOUT_MILLISECONDS * 2));
  });
});

describe('login and logout in Portuguese', () => {
  it('announces the sign-in and the sign-out in pt-BR', async () => {
    const server = createFakeAuthServer();
    const keychain = createFakeKeychain();
    const lines: string[] = [];
    await runLogin({
      oauthClient: oauthClientOf(),
      random: fakeRandom,
      digest: SHA256_RECORD_DIGEST,
      locale: PORTUGUESE_LOCALE,
      startCallback: startCallbackServer,
      lock: createSerialLock(),
      url: ORIGIN,
      keychain,
      fetcher: server.fetcher,
      openBrowser: browserThat({ server }).openBrowser,
      announce: (line) => lines.push(line),
    });
    expect(lines[0]).toMatch(/^Abrindo .+ \(PKCE S256\); entre com sua chave de acesso e escolha o papel$/);
    expect(lines[1]).toBe(`Conectado a ${ORIGIN}; o token de renovação está no Keychain do macOS`);
    const signedOut: string[] = [];
    await runLogout({
      oauthClient: oauthClientOf(),
      locale: PORTUGUESE_LOCALE,
      url: ORIGIN,
      keychain,
      announce: (line) => signedOut.push(line),
    });
    expect(signedOut).toEqual([`Desconectado de ${ORIGIN}: o item do Keychain foi apagado`]);
  });

  it('announces the sign-in and the sign-out in English', async () => {
    const server = createFakeAuthServer();
    const keychain = createFakeKeychain();
    const lines: string[] = [];
    await runLogin({
      oauthClient: oauthClientOf(),
      random: fakeRandom,
      digest: SHA256_RECORD_DIGEST,
      locale: DEFAULT_LOCALE,
      startCallback: startCallbackServer,
      lock: createSerialLock(),
      url: ORIGIN,
      keychain,
      fetcher: server.fetcher,
      openBrowser: browserThat({ server }).openBrowser,
      announce: (line) => lines.push(line),
    });
    expect(lines[1]).toBe(`Signed in to ${ORIGIN}; the refresh token is in the macOS Keychain`);
    const signedOut: string[] = [];
    await runLogout({
      oauthClient: oauthClientOf(),
      locale: DEFAULT_LOCALE,
      url: ORIGIN,
      keychain,
      announce: (line) => signedOut.push(line),
    });
    expect(signedOut).toEqual([`Signed out of ${ORIGIN}: the Keychain item was deleted`]);
  });
});
