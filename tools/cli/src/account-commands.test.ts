import { cliOauthPortsOf } from './cli-wiring';
import { createFakeBrainConnection } from '../../../libs/core/test/fake-brain-connection';
import { createFakeFileSystem } from '../../../libs/core/test/fake-file-system';
import { DEFAULT_LOCALE, type Fetcher, type SessionLog } from '@akasha/core';
import { systemClock } from '@akasha/clock-adapters';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeAuthServer, CLIENT_IDENTIFIER, ORIGIN } from '../test/fakes/fake-auth-server';
import { createFakeKeychain } from '../test/fakes/fake-keychain';
import { fakeEnvironmentOf } from '../test/fakes/fake-environment';
import { fakeRandom } from '../test/fakes/fake-random';
import { createSerialLock } from '../test/fakes/fake-session-lock';
import { openProcessSession } from './account-commands';

const { oauthClient } = cliOauthPortsOf();

const HOST = 'akasha.example';
const INITIAL_REFRESH_TOKEN = 'refresh-0';

afterEach(() => {
  vi.restoreAllMocks();
});

function signedInKeychainWith({ server }: { server: ReturnType<typeof createFakeAuthServer> }) {
  server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
  const keychain = createFakeKeychain();
  keychain.items.set(HOST, { url: ORIGIN, clientId: CLIENT_IDENTIFIER, refreshToken: INITIAL_REFRESH_TOKEN });
  return keychain;
}

function openWith({
  keychain,
  attempts,
  newProviderFetcher,
}: {
  keychain: ReturnType<typeof createFakeKeychain>;
  attempts: SessionLog;
  newProviderFetcher: () => Fetcher;
}) {
  return openProcessSession({
    oauthClient,
    clock: systemClock.now,
    random: fakeRandom,
    environment: fakeEnvironmentOf({ values: { AKASHA_URL: `${ORIGIN}/mcp` } }),
    keychain,
    fileSystem: createFakeFileSystem({ clock: systemClock.now }),
    homeDirectory: { path: () => '/home/akasha' },
    connectBrain: () => createFakeBrainConnection({ answerTextOf: async () => '{}' }),
    lock: createSerialLock(),
    attempts,
    newProviderFetcher,
    locale: DEFAULT_LOCALE,
  });
}

describe('openProcessSession', () => {
  it('reports a failed attempt-log write on stderr and still opens the session', async () => {
    const server = createFakeAuthServer();
    const failingLog: SessionLog = {
      append: () => Promise.reject(new Error('disk is full')),
      tail: async () => [],
    };
    const reports: string[] = [];
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => {
      reports.push(String(chunk));
      return true;
    });
    const { brain } = await openWith({
      keychain: signedInKeychainWith({ server }),
      attempts: failingLog,
      newProviderFetcher: () => server.fetcher,
    });
    expect(brain).toBeDefined();
    expect(reports).toEqual([expect.stringContaining('disk is full')]);
  });

  it('builds a new provider fetcher for each session it opens, so each one starts with a closed circuit', async () => {
    const server = createFakeAuthServer();
    const keychain = signedInKeychainWith({ server });
    const builds = vi.fn(() => server.fetcher);
    const silentLog: SessionLog = { append: async () => undefined, tail: async () => [] };
    await openWith({ keychain, attempts: silentLog, newProviderFetcher: builds });
    await openWith({ keychain, attempts: silentLog, newProviderFetcher: builds });
    expect(builds).toHaveBeenCalledTimes(2);
  });
});
