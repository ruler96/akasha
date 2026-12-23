import { systemClock } from '@akasha/core';
import { access, mkdir, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { NO_HOME_DIRECTORY_MESSAGE, SESSION_LOCK_HEARTBEAT_MESSAGE, SESSION_LOCK_TIMEOUT_MESSAGE } from './auth-constants';
import { lockPathInTemporaryDirectory } from './fake-session-lock';
import { createFileLock, createProcessLock } from './session-lock';
import { fakeRandom } from './fake-random';

vi.mock('node:os', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:os')>();
  return { ...original, homedir: vi.fn(original.homedir) };
});

const SHORT_RETRY_MILLISECONDS = 5;
const SHORT_TIMEOUT_MILLISECONDS = 100;
const SHORT_STALE_MILLISECONDS = 50;
const WORK_STALE_MULTIPLE = 6;
const STALE_MILLISECONDS = 1000;
const LONG_AGO_SECONDS = 3600;
const CONCURRENT_RUNNERS = 6;
const HEARTBEAT_WORK_MILLISECONDS = 700;

async function isPresent({ path }: { path: string }): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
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
    const path = await lockPathInTemporaryDirectory();
    const lock = createFileLock({
      clock: systemClock.now,
      random: { uuid: () => 'injected-holder', fraction: () => 0, bytes: ({ length }) => new Uint8Array(length) },
      path,
    });
    expect(await lock.run(() => readFile(path, 'utf8'))).toBe('injected-holder');
  });

  it('holds the lock file while the work runs and removes it afterwards', async () => {
    const path = await lockPathInTemporaryDirectory();
    const lock = createFileLock({ clock: systemClock.now, random: fakeRandom, path });
    const insideWork = await lock.run(() => isPresent({ path }));
    expect(insideWork).toBe(true);
    expect(await isPresent({ path })).toBe(false);
  });

  it('removes the lock file when the work fails', async () => {
    const path = await lockPathInTemporaryDirectory();
    const lock = createFileLock({ clock: systemClock.now, random: fakeRandom, path });
    await expect(lock.run(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    expect(await isPresent({ path })).toBe(false);
  });

  it('makes a second runner wait until the first one is done', async () => {
    const path = await lockPathInTemporaryDirectory();
    const first = createFileLock({ clock: systemClock.now, random: fakeRandom, path, retryMilliseconds: SHORT_RETRY_MILLISECONDS });
    const second = createFileLock({ clock: systemClock.now, random: fakeRandom, path, retryMilliseconds: SHORT_RETRY_MILLISECONDS });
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
    const path = await lockPathInTemporaryDirectory();
    const first = createFileLock({
      clock: systemClock.now,
      random: fakeRandom,
      path,
      staleMilliseconds: SHORT_STALE_MILLISECONDS,
      retryMilliseconds: SHORT_RETRY_MILLISECONDS,
    });
    const second = createFileLock({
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
    const path = await lockPathInTemporaryDirectory();
    await writeFile(path, 'stale-token');
    const longAgo = new Date(Date.now() - LONG_AGO_SECONDS * 1000);
    await utimes(path, longAgo, longAgo);
    const lock = createFileLock({
      clock: systemClock.now,
      random: fakeRandom,
      path,
      staleMilliseconds: STALE_MILLISECONDS,
      retryMilliseconds: SHORT_RETRY_MILLISECONDS,
    });
    expect(await lock.run(async (acquisition) => acquisition.isTakenOver)).toBe(true);
  });

  it('tells the work it did not take over a free lock and how long it waited', async () => {
    const path = await lockPathInTemporaryDirectory();
    const lock = createFileLock({ clock: systemClock.now, random: fakeRandom, path });
    expect(await lock.run(async (acquisition) => acquisition)).toEqual({ waitedMilliseconds: expect.any(Number), isTakenOver: false });
  });

  it('takes over a lock whose owner is gone', async () => {
    const path = await lockPathInTemporaryDirectory();
    await writeFile(path, '');
    const longAgo = new Date(Date.now() - LONG_AGO_SECONDS * 1000);
    await utimes(path, longAgo, longAgo);
    const lock = createFileLock({
      clock: systemClock.now,
      random: fakeRandom,
      path,
      staleMilliseconds: STALE_MILLISECONDS,
      retryMilliseconds: SHORT_RETRY_MILLISECONDS,
    });
    expect(await lock.run(async () => 'done')).toBe('done');
  });

  it('gives up with a clear message when a live lock is never released', async () => {
    const path = await lockPathInTemporaryDirectory();
    await writeFile(path, '');
    const lock = createFileLock({
      clock: systemClock.now,
      random: fakeRandom,
      path,
      staleMilliseconds: LONG_AGO_SECONDS * 1000,
      retryMilliseconds: SHORT_RETRY_MILLISECONDS,
      timeoutMilliseconds: SHORT_TIMEOUT_MILLISECONDS,
    });
    await expect(lock.run(async () => 'never')).rejects.toThrow('Another akasha process');
    expect(await isPresent({ path })).toBe(true);
  });

  it('leaves the lock of the successor in place when the old holder finishes after a takeover', async () => {
    const path = await lockPathInTemporaryDirectory();
    const slow = createFileLock({ clock: systemClock.now, random: fakeRandom, path, retryMilliseconds: SHORT_RETRY_MILLISECONDS });
    const successor = createFileLock({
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
    const successorToken = await readFile(path, 'utf8');
    slowGate.release();
    await slowRun;
    expect(await readFile(path, 'utf8')).toBe(successorToken);
    successorGate.release();
    await successorRun;
    expect(await isPresent({ path })).toBe(false);
  });

  it('puts back a fresh lock that replaced the stale one while a takeover was under way', async () => {
    const path = await lockPathInTemporaryDirectory();
    await writeFile(path, 'stale-token');
    const longAgo = new Date(Date.now() - LONG_AGO_SECONDS * 1000);
    await utimes(path, longAgo, longAgo);
    const lock = createFileLock({
      clock: systemClock.now,
      random: fakeRandom,
      path,
      staleMilliseconds: STALE_MILLISECONDS,
      retryMilliseconds: SHORT_RETRY_MILLISECONDS,
      timeoutMilliseconds: SHORT_TIMEOUT_MILLISECONDS,
      beforeTakeOver: async () => {
        await rm(path);
        await writeFile(path, 'fresh-token');
      },
    });
    await expect(lock.run(async () => 'never')).rejects.toThrow('Another akasha process');
    expect(await readFile(path, 'utf8')).toBe('fresh-token');
    expect((await readdir(dirname(path))).filter((name) => name.endsWith('.stale'))).toEqual([]);
  });

  it('lets exactly one of several concurrent takeovers of a stale lock hold it', async () => {
    const path = await lockPathInTemporaryDirectory();
    await writeFile(path, 'stale-token');
    const longAgo = new Date(Date.now() - LONG_AGO_SECONDS * 1000);
    await utimes(path, longAgo, longAgo);
    let holders = 0;
    let mostHolders = 0;
    const runners = Array.from({ length: CONCURRENT_RUNNERS }, () =>
      createFileLock({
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
    expect(await isPresent({ path })).toBe(false);
  });

  it('recovers when a takeover died holding its own guard', async () => {
    const path = await lockPathInTemporaryDirectory();
    await writeFile(path, 'stale-token');
    await writeFile(`${path}.takeover`, 'dead-takeover');
    const longAgo = new Date(Date.now() - LONG_AGO_SECONDS * 1000);
    await utimes(path, longAgo, longAgo);
    await utimes(`${path}.takeover`, longAgo, longAgo);
    const lock = createFileLock({
      clock: systemClock.now,
      random: fakeRandom,
      path,
      staleMilliseconds: STALE_MILLISECONDS,
      retryMilliseconds: SHORT_RETRY_MILLISECONDS,
    });
    await expect(lock.run(async () => 'held')).resolves.toBe('held');
    expect(await isPresent({ path: `${path}.takeover` })).toBe(false);
  });

  it('does not touch the home directory until the lock is used', async () => {
    vi.mocked(homedir).mockImplementationOnce(() => {
      throw new Error('uv_os_homedir ENOENT');
    });
    const lock = createProcessLock({ clock: systemClock.now, random: fakeRandom });
    await expect(lock.run(async () => 'held')).rejects.toThrow(NO_HOME_DIRECTORY_MESSAGE);
  });

  it('does not take over a lock that its holder renewed while the takeover was being prepared', async () => {
    const path = await lockPathInTemporaryDirectory();
    await writeFile(path, 'stale-token');
    const longAgo = new Date(Date.now() - LONG_AGO_SECONDS * 1000);
    await utimes(path, longAgo, longAgo);
    const lock = createFileLock({
      clock: systemClock.now,
      random: fakeRandom,
      path,
      staleMilliseconds: STALE_MILLISECONDS,
      retryMilliseconds: SHORT_RETRY_MILLISECONDS,
      timeoutMilliseconds: SHORT_TIMEOUT_MILLISECONDS,
      beforeTakeOver: () => utimes(path, new Date(), new Date()),
    });
    await expect(lock.run(async () => undefined)).rejects.toThrow(SESSION_LOCK_TIMEOUT_MESSAGE);
    expect(await readFile(path, 'utf8')).toBe('stale-token');
  });

  it('fails the work when the heartbeat cannot renew the lock', async () => {
    const path = await lockPathInTemporaryDirectory();
    const lock = createFileLock({
      clock: systemClock.now,
      random: fakeRandom,
      path,
      staleMilliseconds: STALE_MILLISECONDS,
      touchFile: async () => {
        throw new Error('disk is full');
      },
    });
    await expect(lock.run(() => new Promise((resolve) => setTimeout(() => resolve('done'), HEARTBEAT_WORK_MILLISECONDS)))).rejects.toThrow(
      SESSION_LOCK_HEARTBEAT_MESSAGE,
    );
  });

  it('reads staleness from the injected clock, so a skewed system clock cannot keep a dead lock', async () => {
    const path = await lockPathInTemporaryDirectory();
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, 'dead-holder');
    const lock = createFileLock({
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
