import { createFakeBrainConnection } from '../../../libs/core/test/fake-brain-connection';
import { createFakeFileSystem } from '../../../libs/core/test/fake-file-system';
import { DEFAULT_LOCALE, systemClock, type SessionLog } from '@akasha/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeAuthServer, CLIENT_IDENTIFIER, ORIGIN } from '../test/fakes/fake-auth-server';
import { createFakeKeychain } from '../test/fakes/fake-keychain';
import { fakeEnvironmentOf } from '../test/fakes/fake-environment';
import { fakeRandom } from '../test/fakes/fake-random';
import { createSerialLock } from '../test/fakes/fake-session-lock';
import { openProcessSession } from './account-commands';

const HOST = 'akasha.example';
const INITIAL_REFRESH_TOKEN = 'refresh-0';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('openProcessSession', () => {
  it('reports a failed attempt-log write on stderr and still opens the session', async () => {
    const server = createFakeAuthServer();
    server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
    const keychain = createFakeKeychain();
    keychain.items.set(HOST, { url: ORIGIN, clientId: CLIENT_IDENTIFIER, refreshToken: INITIAL_REFRESH_TOKEN });
    const failingLog: SessionLog = {
      append: () => Promise.reject(new Error('disk is full')),
      tail: async () => [],
    };
    const reports: string[] = [];
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => {
      reports.push(String(chunk));
      return true;
    });
    const { brain } = await openProcessSession({
      clock: systemClock.now,
      random: fakeRandom,
      environment: fakeEnvironmentOf({ values: { AKASHA_URL: `${ORIGIN}/mcp` } }),
      keychain,
      fileSystem: createFakeFileSystem({ clock: systemClock.now }),
      homeDirectory: { path: () => '/home/akasha' },
      connectBrain: () => createFakeBrainConnection({ answerTextOf: async () => '{}' }),
      lock: createSerialLock(),
      attempts: failingLog,
      providerFetcher: server.fetcher,
      locale: DEFAULT_LOCALE,
    });
    expect(brain).toBeDefined();
    expect(reports).toEqual([expect.stringContaining('disk is full')]);
  });
});
