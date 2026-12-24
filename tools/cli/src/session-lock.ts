import type { Random } from '@akasha/core';
import { DIRECTORY_MODE, FILE_MODE } from '@akasha/client';
import { OutputTextKey } from '@akasha/core';
import { mkdir, open, readFile, rm, stat, utimes } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  SESSION_LOCK_DIRECTORY,
  SESSION_LOCK_FILE,
  SESSION_LOCK_HEARTBEATS_PER_STALE_WINDOW,
  SESSION_LOCK_RETRY_MILLISECONDS,
  SESSION_LOCK_STALE_MILLISECONDS,
  SESSION_LOCK_TIMEOUT_MILLISECONDS,
} from './auth-constants';
import { isMissingFile } from './file-errors';
import { nodeRepeatOf, nodePauseOf } from './adapters/node-adapters';
import { NEVER_ABORTED_SIGNAL } from './constants';
import { CommandFailure } from './command-failure';

export type LockAcquisition = { waitedMilliseconds: number; isTakenOver: boolean };

export type SessionLock = { run: <Result>(work: (acquisition: LockAcquisition) => Promise<Result>) => Promise<Result> };

type LockOptions = {
  path: string;
  staleMilliseconds: number;
  retryMilliseconds: number;
  timeoutMilliseconds: number;
  beforeTakeOver: () => Promise<void>;
  touchFile: (target: { path: string; at: Date }) => Promise<void>;
  clock: () => number;
  random: Random;
};

const FILE_EXISTS_CODE = 'EEXIST';
const EXCLUSIVE_CREATE_FLAG = 'wx';
const TAKEOVER_SUFFIX = 'takeover';

function isExistingFile({ error }: { error: unknown }): boolean {
  return error instanceof Error && 'code' in error && error.code === FILE_EXISTS_CODE;
}

async function staleHolderOf({
  path,
  staleMilliseconds,
  clock,
}: {
  path: string;
  staleMilliseconds: number;
  clock: () => number;
}): Promise<string | null> {
  try {
    const holder = await readFile(path, 'utf8');
    const { mtimeMs } = await stat(path);
    return clock() - mtimeMs > staleMilliseconds ? holder : null;
  } catch (error) {
    if (isMissingFile({ error })) return null;
    throw error;
  }
}

async function tryCreate({ path, token }: { path: string; token: string }): Promise<boolean> {
  try {
    const handle = await open(path, EXCLUSIVE_CREATE_FLAG, FILE_MODE);
    await handle.writeFile(token);
    await handle.close();
    return true;
  } catch (error) {
    if (isExistingFile({ error })) return false;
    throw error;
  }
}

async function touch({ path, at }: { path: string; at: Date }): Promise<void> {
  await utimes(path, at, at).catch((error: unknown) => {
    if (!isMissingFile({ error })) throw error;
  });
}

async function release({ path, token }: { path: string; token: string }): Promise<void> {
  try {
    if ((await readFile(path, 'utf8')) !== token) return;
    await rm(path, { force: true });
  } catch (error) {
    if (isMissingFile({ error })) return;
    throw error;
  }
}

async function waitForGuard({
  guardPath,
  staleMilliseconds,
  retryMilliseconds,
  clock,
}: {
  guardPath: string;
  staleMilliseconds: number;
  retryMilliseconds: number;
  clock: () => number;
}): Promise<void> {
  const deadGuard = await staleHolderOf({ path: guardPath, staleMilliseconds, clock });
  if (deadGuard === null) return nodePauseOf()({ milliseconds: retryMilliseconds, signal: NEVER_ABORTED_SIGNAL });
  await rm(guardPath, { force: true });
}

// NB ADR 0011: a stale lock is taken over under a takeover guard that only one process holds; the holder removes the lock only if it still holds the stale token it checked, so a fresh lock is never removed and two takeovers never both create one.
async function takeOver({ options, staleHolder }: { options: LockOptions; staleHolder: string }): Promise<boolean> {
  const { path, staleMilliseconds, retryMilliseconds, beforeTakeOver, clock, random } = options;
  await beforeTakeOver();
  const guardPath = `${path}.${TAKEOVER_SUFFIX}`;
  const guardToken = random.uuid();
  const isGuarded = await tryCreate({ path: guardPath, token: guardToken });
  if (!isGuarded) {
    await waitForGuard({ guardPath, staleMilliseconds, retryMilliseconds, clock });
    return false;
  }
  let isRemoved = false;
  try {
    const isStillStale = (await staleHolderOf({ path, staleMilliseconds, clock })) === staleHolder;
    if (isStillStale) {
      await rm(path, { force: true });
      isRemoved = true;
    }
  } catch (error) {
    if (!isMissingFile({ error })) throw error;
  } finally {
    await release({ path: guardPath, token: guardToken });
  }
  return isRemoved;
}

async function acquire({
  options,
  startedAt,
  token,
}: {
  options: LockOptions;
  startedAt: number;
  token: string;
}): Promise<{ isTakenOver: boolean }> {
  const { path, staleMilliseconds, retryMilliseconds, timeoutMilliseconds, clock } = options;
  if (await tryCreate({ path, token })) return { isTakenOver: false };
  const isTimedOut = clock() - startedAt > timeoutMilliseconds;
  if (isTimedOut) throw new CommandFailure({ key: OutputTextKey.SessionLockBusy, values: {} });
  const staleHolder = await staleHolderOf({ path, staleMilliseconds, clock });
  if (staleHolder === null) {
    await nodePauseOf()({ milliseconds: retryMilliseconds, signal: NEVER_ABORTED_SIGNAL });
    return acquire({ options, startedAt, token });
  }
  const isRemoved = await takeOver({ options, staleHolder });
  const acquired = await acquire({ options, startedAt, token });
  return { isTakenOver: isRemoved || acquired.isTakenOver };
}

// NB ADR 0011: the refresh token rotates on every use, so the read of the Keychain, the refresh and the write of the new token run under one lock shared by every akasha process of the user.
export function createFileLock({
  path,
  staleMilliseconds = SESSION_LOCK_STALE_MILLISECONDS,
  retryMilliseconds = SESSION_LOCK_RETRY_MILLISECONDS,
  timeoutMilliseconds = SESSION_LOCK_TIMEOUT_MILLISECONDS,
  beforeTakeOver = async () => undefined,
  touchFile = touch,
  clock,
  random,
}: {
  path: string;
  staleMilliseconds?: number;
  retryMilliseconds?: number;
  timeoutMilliseconds?: number;
  beforeTakeOver?: () => Promise<void>;
  touchFile?: (target: { path: string; at: Date }) => Promise<void>;
  clock: () => number;
  random: Random;
}): SessionLock {
  const options = { path, staleMilliseconds, retryMilliseconds, timeoutMilliseconds, beforeTakeOver, touchFile, clock, random };
  return {
    async run(work) {
      await mkdir(dirname(path), { recursive: true, mode: DIRECTORY_MODE });
      const token = random.uuid();
      const startedAt = clock();
      const { isTakenOver } = await acquire({ options, startedAt, token });
      let heartbeatFailure: unknown = null;
      const heartbeat = nodeRepeatOf()({
        milliseconds: staleMilliseconds / SESSION_LOCK_HEARTBEATS_PER_STALE_WINDOW,
        run: () => {
          touchFile({ path, at: new Date(clock()) }).catch((error: unknown) => {
            heartbeatFailure = error;
            heartbeat.cancel();
          });
        },
      });
      try {
        const result = await work({ waitedMilliseconds: clock() - startedAt, isTakenOver });
        if (heartbeatFailure !== null)
          throw new CommandFailure({ key: OutputTextKey.SessionLockLost, values: {}, cause: heartbeatFailure });
        return result;
      } finally {
        heartbeat.cancel();
        await release({ path, token });
      }
    },
  };
}

function processLockPathOf(): string {
  return join(homeDirectoryOf(), ...SESSION_LOCK_DIRECTORY, SESSION_LOCK_FILE);
}

export function homeDirectoryOf(): string {
  try {
    return homedir();
  } catch {
    throw new CommandFailure({ key: OutputTextKey.NoHomeDirectory, values: {} });
  }
}

export function createProcessLock({ clock, random }: { clock: () => number; random: Random }): SessionLock {
  return {
    async run(work) {
      return createFileLock({ path: processLockPathOf(), clock, random }).run(work);
    },
  };
}
