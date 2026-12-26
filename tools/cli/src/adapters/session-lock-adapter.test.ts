import { ANSWER_POLICY, oauthClientOf } from '@akasha/client';
import { isMissingFile, requiredHomeDirectoryOf, systemClock } from '@akasha/core';
import { dirname } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cliBrainPortsOf } from '../cli-wiring';
import { createFakeAuthServer, CLIENT_IDENTIFIER, ORIGIN } from '../../test/fakes/fake-auth-server';
import { createFakeKeychain } from '../../test/fakes/fake-keychain';
import { openSession } from '../session';
import { homedir } from 'node:os';
import { environmentLockOf } from '../session';
import { fakeEnvironmentOf } from '../../test/fakes/fake-environment';
import { createLockWorkspace } from '../../test/fakes/fake-session-lock';
import { createFakeFileSystem } from '../../../../libs/core/test/fake-file-system';
import { SymlinkPolicy, WriteDisposition, type FileSystem, type SessionLock } from '@akasha/core';
import { createFileLock, createProcessLock } from './session-lock-adapter';
import { fakeRandom } from '../../test/fakes/fake-random';
import { nodePauseOf, nodeRepeatOf } from './node-adapters';

const SHORT_RETRY_MILLISECONDS = 5;
const SHORT_TIMEOUT_MILLISECONDS = 100;
const SHORT_STALE_MILLISECONDS = 50;
const WORK_STALE_MULTIPLE = 6;
const STALE_MILLISECONDS = 1000;
const LONG_AGO_SECONDS = 3600;
const CONCURRENT_RUNNERS = 6;
const HEARTBEAT_WORK_MILLISECONDS = 700;
const FILE_MODE = 0o600;

async function isPresent({ fileSystem, path }: { fileSystem: FileSystem; path: string }): Promise<boolean> {
  return fileSystem.statOf({ path }).then(
    () => true,
    () => false,
  );
}

async function readTextOf({ fileSystem, path }: { fileSystem: FileSystem; path: string }): Promise<string> {
  return fileSystem.readText({ path, symlinkPolicy: SymlinkPolicy.Follow });
}

async function writeTextOf({ fileSystem, path, text }: { fileSystem: FileSystem; path: string; text: string }): Promise<void> {
  await fileSystem.writeText({ path, text, mode: FILE_MODE, disposition: WriteDisposition.Truncate, symlinkPolicy: SymlinkPolicy.Follow });
}

function deferred(): { promise: Promise<void>; release: () => void } {
  let release = (): void => undefined;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

describe('session lock', () => {
  it('writes the holder token from the injected random source', async () => {
    const { fileSystem, path } = await createLockWorkspace();
    const lock = createFileLock({
      isMissingFile,
      pause: nodePauseOf(),
      repeat: nodeRepeatOf(),
      fileSystem,
      clock: systemClock.now,
      random: { uuid: () => 'injected-holder', fraction: () => 0, bytes: ({ length }) => new Uint8Array(length) },
      path,
    });
    expect(await lock.run(() => readTextOf({ fileSystem, path }))).toBe('injected-holder');
  });

  it('holds the lock file while the work runs and removes it afterwards', async () => {
    const { fileSystem, path } = await createLockWorkspace();
    const lock = createFileLock({
      isMissingFile,
      pause: nodePauseOf(),
      repeat: nodeRepeatOf(),
      fileSystem,
      clock: systemClock.now,
      random: fakeRandom,
      path,
    });
    const insideWork = await lock.run(() => isPresent({ fileSystem, path }));
    expect(insideWork).toBe(true);
    expect(await isPresent({ fileSystem, path })).toBe(false);
  });

  it('removes the lock file when the work fails', async () => {
    const { fileSystem, path } = await createLockWorkspace();
    const lock = createFileLock({
      isMissingFile,
      pause: nodePauseOf(),
      repeat: nodeRepeatOf(),
      fileSystem,
      clock: systemClock.now,
      random: fakeRandom,
      path,
    });
    await expect(lock.run(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    expect(await isPresent({ fileSystem, path })).toBe(false);
  });

  it('makes a second runner wait until the first one is done', async () => {
    const { fileSystem, path } = await createLockWorkspace();
    const first = createFileLock({
      isMissingFile,
      pause: nodePauseOf(),
      repeat: nodeRepeatOf(),
      fileSystem,
      clock: systemClock.now,
      random: fakeRandom,
      path,
      retryMilliseconds: SHORT_RETRY_MILLISECONDS,
    });
    const second = createFileLock({
      isMissingFile,
      pause: nodePauseOf(),
      repeat: nodeRepeatOf(),
      fileSystem,
      clock: systemClock.now,
      random: fakeRandom,
      path,
      retryMilliseconds: SHORT_RETRY_MILLISECONDS,
    });
    const events: string[] = [];
    const gate = deferred();
    const started = deferred();
    const firstRun = first.run(async () => {
      events.push('first:start');
      started.release();
      await gate.promise;
      events.push('first:end');
    });
    await started.promise;
    const secondRun = second.run(async () => {
      events.push('second:start');
    });
    await new Promise((resolve) => setTimeout(resolve, SHORT_RETRY_MILLISECONDS * 4));
    expect(events).toEqual(['first:start']);
    gate.release();
    await Promise.all([firstRun, secondRun]);
    expect(events).toEqual(['first:start', 'first:end', 'second:start']);
  });

  it('does not take over a lock whose owner is still working past the stale window', async () => {
    const { fileSystem, path } = await createLockWorkspace();
    const first = createFileLock({
      isMissingFile,
      pause: nodePauseOf(),
      repeat: nodeRepeatOf(),
      fileSystem,
      clock: systemClock.now,
      random: fakeRandom,
      path,
      staleMilliseconds: SHORT_STALE_MILLISECONDS,
      retryMilliseconds: SHORT_RETRY_MILLISECONDS,
    });
    const second = createFileLock({
      isMissingFile,
      pause: nodePauseOf(),
      repeat: nodeRepeatOf(),
      fileSystem,
      clock: systemClock.now,
      random: fakeRandom,
      path,
      staleMilliseconds: SHORT_STALE_MILLISECONDS,
      retryMilliseconds: SHORT_RETRY_MILLISECONDS,
    });
    const events: string[] = [];
    const started = deferred();
    const firstRun = first.run(async () => {
      events.push('first:start');
      started.release();
      await new Promise((resolve) => setTimeout(resolve, SHORT_STALE_MILLISECONDS * WORK_STALE_MULTIPLE));
      events.push('first:end');
    });
    await started.promise;
    const secondRun = second.run(async () => {
      events.push('second:start');
    });
    await Promise.all([firstRun, secondRun]);
    expect(events).toEqual(['first:start', 'first:end', 'second:start']);
  });

  it('tells the work whether it took over a stale lock', async () => {
    const { fileSystem, path } = await createLockWorkspace();
    await writeTextOf({ fileSystem, path: path, text: 'stale-token' });
    const longAgo = new Date(Date.now() - LONG_AGO_SECONDS * 1000);
    await fileSystem.setModifiedTime({ path: path, at: longAgo });
    const lock = createFileLock({
      isMissingFile,
      pause: nodePauseOf(),
      repeat: nodeRepeatOf(),
      fileSystem,
      clock: systemClock.now,
      random: fakeRandom,
      path,
      staleMilliseconds: STALE_MILLISECONDS,
      retryMilliseconds: SHORT_RETRY_MILLISECONDS,
    });
    expect(await lock.run(async (acquisition) => acquisition.isTakenOver)).toBe(true);
  });

  it('tells the work it did not take over a free lock and how long it waited', async () => {
    const { fileSystem, path } = await createLockWorkspace();
    const lock = createFileLock({
      isMissingFile,
      pause: nodePauseOf(),
      repeat: nodeRepeatOf(),
      fileSystem,
      clock: systemClock.now,
      random: fakeRandom,
      path,
    });
    expect(await lock.run(async (acquisition) => acquisition)).toEqual({ waitedMilliseconds: expect.any(Number), isTakenOver: false });
  });

  it('takes over a lock whose owner is gone', async () => {
    const { fileSystem, path } = await createLockWorkspace();
    await writeTextOf({ fileSystem, path: path, text: '' });
    const longAgo = new Date(Date.now() - LONG_AGO_SECONDS * 1000);
    await fileSystem.setModifiedTime({ path: path, at: longAgo });
    const lock = createFileLock({
      isMissingFile,
      pause: nodePauseOf(),
      repeat: nodeRepeatOf(),
      fileSystem,
      clock: systemClock.now,
      random: fakeRandom,
      path,
      staleMilliseconds: STALE_MILLISECONDS,
      retryMilliseconds: SHORT_RETRY_MILLISECONDS,
    });
    expect(await lock.run(async () => 'done')).toBe('done');
  });

  it('gives up with a clear message when a live lock is never released', async () => {
    const { fileSystem, path } = await createLockWorkspace();
    await writeTextOf({ fileSystem, path: path, text: '' });
    const lock = createFileLock({
      isMissingFile,
      pause: nodePauseOf(),
      repeat: nodeRepeatOf(),
      fileSystem,
      clock: systemClock.now,
      random: fakeRandom,
      path,
      staleMilliseconds: LONG_AGO_SECONDS * 1000,
      retryMilliseconds: SHORT_RETRY_MILLISECONDS,
      timeoutMilliseconds: SHORT_TIMEOUT_MILLISECONDS,
    });
    await expect(lock.run(async () => 'never')).rejects.toThrow('Another akasha process');
    expect(await isPresent({ fileSystem, path })).toBe(true);
  });

  it('leaves the lock of the successor in place when the old holder finishes after a takeover', async () => {
    const { fileSystem, path } = await createLockWorkspace();
    const slow = createFileLock({
      isMissingFile,
      pause: nodePauseOf(),
      repeat: nodeRepeatOf(),
      fileSystem,
      clock: systemClock.now,
      random: fakeRandom,
      path,
      retryMilliseconds: SHORT_RETRY_MILLISECONDS,
    });
    const successor = createFileLock({
      isMissingFile,
      pause: nodePauseOf(),
      repeat: nodeRepeatOf(),
      fileSystem,
      clock: systemClock.now,
      random: fakeRandom,
      path,
      staleMilliseconds: 0,
      retryMilliseconds: SHORT_RETRY_MILLISECONDS,
    });
    const slowGate = deferred();
    const successorGate = deferred();
    const slowStarted = deferred();
    const successorStarted = deferred();
    const slowRun = slow.run(async () => {
      slowStarted.release();
      await slowGate.promise;
    });
    await slowStarted.promise;
    const successorRun = successor.run(async () => {
      successorStarted.release();
      await successorGate.promise;
    });
    await successorStarted.promise;
    const successorToken = await readTextOf({ fileSystem, path });
    slowGate.release();
    await slowRun;
    expect(await readTextOf({ fileSystem, path })).toBe(successorToken);
    successorGate.release();
    await successorRun;
    expect(await isPresent({ fileSystem, path })).toBe(false);
  });

  it('puts back a fresh lock that replaced the stale one while a takeover was under way', async () => {
    const { fileSystem, path } = await createLockWorkspace();
    await writeTextOf({ fileSystem, path: path, text: 'stale-token' });
    const longAgo = new Date(Date.now() - LONG_AGO_SECONDS * 1000);
    await fileSystem.setModifiedTime({ path: path, at: longAgo });
    const lock = createFileLock({
      isMissingFile,
      pause: nodePauseOf(),
      repeat: nodeRepeatOf(),
      fileSystem,
      clock: systemClock.now,
      random: fakeRandom,
      path,
      staleMilliseconds: STALE_MILLISECONDS,
      retryMilliseconds: SHORT_RETRY_MILLISECONDS,
      timeoutMilliseconds: SHORT_TIMEOUT_MILLISECONDS,
      beforeTakeOver: async () => {
        await fileSystem.remove({ path });
        await writeTextOf({ fileSystem, path: path, text: 'fresh-token' });
      },
    });
    await expect(lock.run(async () => 'never')).rejects.toThrow('Another akasha process');
    expect(await readTextOf({ fileSystem, path })).toBe('fresh-token');
    expect((await fileSystem.listNames({ path: dirname(path) })).filter((name) => name.endsWith('.stale'))).toEqual([]);
  });

  it('lets exactly one of several concurrent takeovers of a stale lock hold it', async () => {
    const { fileSystem, path } = await createLockWorkspace();
    await writeTextOf({ fileSystem, path: path, text: 'stale-token' });
    const longAgo = new Date(Date.now() - LONG_AGO_SECONDS * 1000);
    await fileSystem.setModifiedTime({ path: path, at: longAgo });
    let holders = 0;
    let mostHolders = 0;
    const runners = Array.from({ length: CONCURRENT_RUNNERS }, () =>
      createFileLock({
        isMissingFile,
        pause: nodePauseOf(),
        repeat: nodeRepeatOf(),
        fileSystem,
        clock: systemClock.now,
        random: fakeRandom,
        path,
        staleMilliseconds: STALE_MILLISECONDS,
        retryMilliseconds: SHORT_RETRY_MILLISECONDS,
      }).run(async () => {
        holders += 1;
        mostHolders = Math.max(mostHolders, holders);
        await new Promise((resolve) => setTimeout(resolve, SHORT_RETRY_MILLISECONDS * 4));
        holders -= 1;
      }),
    );
    await Promise.all(runners);
    expect(mostHolders).toBe(1);
    expect(await isPresent({ fileSystem, path })).toBe(false);
  });

  it('recovers when a takeover died holding its own guard', async () => {
    const { fileSystem, path } = await createLockWorkspace();
    await writeTextOf({ fileSystem, path: path, text: 'stale-token' });
    await writeTextOf({ fileSystem, path: `${path}.takeover`, text: 'dead-takeover' });
    const longAgo = new Date(Date.now() - LONG_AGO_SECONDS * 1000);
    await fileSystem.setModifiedTime({ path: path, at: longAgo });
    await fileSystem.setModifiedTime({ path: `${path}.takeover`, at: longAgo });
    const lock = createFileLock({
      isMissingFile,
      pause: nodePauseOf(),
      repeat: nodeRepeatOf(),
      fileSystem,
      clock: systemClock.now,
      random: fakeRandom,
      path,
      staleMilliseconds: STALE_MILLISECONDS,
      retryMilliseconds: SHORT_RETRY_MILLISECONDS,
    });
    await expect(lock.run(async () => 'held')).resolves.toBe('held');
    expect(await isPresent({ fileSystem, path: `${path}.takeover` })).toBe(false);
  });

  it('does not touch the home directory until the lock is used', async () => {
    const lock = createProcessLock({
      pause: nodePauseOf(),
      repeat: nodeRepeatOf(),
      fileSystem: createFakeFileSystem({ clock: systemClock.now }),
      clock: systemClock.now,
      random: fakeRandom,
      homeDirectory: { path: () => null },
      requiredHomeDirectoryOf,
      isMissingFile,
    });
    await expect(lock.run(async () => 'held')).rejects.toThrow('No home directory');
  });

  it('does not take over a lock that its holder renewed while the takeover was being prepared', async () => {
    const { fileSystem, path } = await createLockWorkspace();
    await writeTextOf({ fileSystem, path: path, text: 'stale-token' });
    const longAgo = new Date(Date.now() - LONG_AGO_SECONDS * 1000);
    await fileSystem.setModifiedTime({ path: path, at: longAgo });
    const lock = createFileLock({
      isMissingFile,
      pause: nodePauseOf(),
      repeat: nodeRepeatOf(),
      fileSystem,
      clock: systemClock.now,
      random: fakeRandom,
      path,
      staleMilliseconds: STALE_MILLISECONDS,
      retryMilliseconds: SHORT_RETRY_MILLISECONDS,
      timeoutMilliseconds: SHORT_TIMEOUT_MILLISECONDS,
      beforeTakeOver: () => fileSystem.setModifiedTime({ path, at: new Date() }),
    });
    await expect(lock.run(async () => undefined)).rejects.toThrow('Another akasha process is refreshing the session');
    expect(await readTextOf({ fileSystem, path })).toBe('stale-token');
  });

  it('fails the work when the heartbeat cannot renew the lock', async () => {
    const { fileSystem, path } = await createLockWorkspace();
    const lock = createFileLock({
      isMissingFile,
      pause: nodePauseOf(),
      repeat: nodeRepeatOf(),
      fileSystem,
      clock: systemClock.now,
      random: fakeRandom,
      path,
      staleMilliseconds: STALE_MILLISECONDS,
      touchFile: async () => {
        throw new Error('disk is full');
      },
    });
    await expect(lock.run(() => new Promise((resolve) => setTimeout(() => resolve('done'), HEARTBEAT_WORK_MILLISECONDS)))).rejects.toThrow(
      'The session lock could not be renewed',
    );
  });

  it('reads staleness from the injected clock, so a skewed system clock cannot keep a dead lock', async () => {
    const { fileSystem, path } = await createLockWorkspace();
    await writeTextOf({ fileSystem, path: path, text: 'dead-holder' });
    const lock = createFileLock({
      isMissingFile,
      pause: nodePauseOf(),
      repeat: nodeRepeatOf(),
      fileSystem,
      path,
      staleMilliseconds: STALE_MILLISECONDS,
      retryMilliseconds: SHORT_RETRY_MILLISECONDS,
      timeoutMilliseconds: SHORT_TIMEOUT_MILLISECONDS,
      clock: () => Date.now() + STALE_MILLISECONDS * WORK_STALE_MULTIPLE,
      random: fakeRandom,
    });
    await expect(lock.run(async ({ isTakenOver }) => isTakenOver)).resolves.toBe(true);
  });
});

vi.mock('node:os', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:os')>();
  return { ...original, homedir: vi.fn(original.homedir) };
});

const TOKEN_ENVIRONMENT = fakeEnvironmentOf({ values: { AKASHA_URL: 'https://akasha.example', AKASHA_TOKEN: 'token-for-tests' } });

describe('environmentLockOf', () => {
  it('runs the work without touching the home directory when the token comes from the environment', async () => {
    vi.mocked(homedir).mockImplementationOnce(() => {
      throw new Error('uv_os_homedir ENOENT');
    });
    const processLock = createProcessLock({
      pause: nodePauseOf(),
      repeat: nodeRepeatOf(),
      clock: systemClock.now,
      random: fakeRandom,
      fileSystem: createFakeFileSystem({ clock: systemClock.now }),
      homeDirectory: { path: () => null },
      requiredHomeDirectoryOf,
      isMissingFile,
    });
    await expect(environmentLockOf({ environment: TOKEN_ENVIRONMENT, processLock }).run(async () => 'written')).resolves.toBe('written');
    expect(vi.mocked(homedir)).not.toHaveBeenCalled();
  });
});

describe('the session lock shared by two processes', () => {
  const HOST = 'akasha.example';
  const INITIAL_REFRESH_TOKEN = 'refresh-0';
  let lock: SessionLock;

  beforeEach(async () => {
    const { fileSystem, path } = await createLockWorkspace();
    lock = createFileLock({
      isMissingFile,
      pause: nodePauseOf(),
      repeat: nodeRepeatOf(),
      path,
      fileSystem,
      clock: systemClock.now,
      random: fakeRandom,
    });
  });

  function signedInKeychain() {
    const keychain = createFakeKeychain();
    keychain.items.set(HOST, { url: ORIGIN, clientId: CLIENT_IDENTIFIER, refreshToken: INITIAL_REFRESH_TOKEN });
    return keychain;
  }

  it('lets two processes open a session at once without either one reusing the rotated refresh token', async () => {
    const server = createFakeAuthServer();
    server.seedRefreshToken({ refreshToken: INITIAL_REFRESH_TOKEN });
    const keychain = signedInKeychain();
    const sessions = await Promise.all(
      [1, 2].map(() =>
        openSession({
          oauthClient: oauthClientOf({ answerPolicy: ANSWER_POLICY }),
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
          oauthClient: oauthClientOf({ answerPolicy: ANSWER_POLICY }),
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
      opened.map(({ session, fetcher }) => cliBrainPortsOf({ session, fetcher }).brain.callToolText({ name: 'status', toolArguments: {} })),
    );
    expect(texts.every((text) => text.includes('untrusted_content'))).toBe(true);
    expect(server.isGrantRevoked()).toBe(false);
    expect(keychain.items.get(HOST)?.refreshToken).toBe(server.latestRefreshToken());
  });
});
