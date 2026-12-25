import type { Random } from '@akasha/core';
import { DIRECTORY_MODE, FILE_MODE } from '@akasha/client';
import { OutputTextKey } from '@akasha/core';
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
import type { HomeDirectory } from './home-directory-port';
import { SymlinkPolicy, WriteDisposition, type FileSystem } from './file-system-port';

export type LockAcquisition = { waitedMilliseconds: number; isTakenOver: boolean };

export type SessionLock = { run: <Result>(work: (acquisition: LockAcquisition) => Promise<Result>) => Promise<Result> };

type LockOptions = {
  path: string;
  fileSystem: FileSystem;
  staleMilliseconds: number;
  retryMilliseconds: number;
  timeoutMilliseconds: number;
  beforeTakeOver: () => Promise<void>;
  touchFile: (target: { path: string; at: Date }) => Promise<void>;
  clock: () => number;
  random: Random;
};

const FILE_EXISTS_CODE = 'EEXIST';
const TAKEOVER_SUFFIX = 'takeover';

function isExistingFile({ error }: { error: unknown }): boolean {
  return error instanceof Error && 'code' in error && error.code === FILE_EXISTS_CODE;
}

async function staleHolderOf({
  path,
  staleMilliseconds,
  clock,
  fileSystem,
}: {
  path: string;
  staleMilliseconds: number;
  clock: () => number;
  fileSystem: FileSystem;
}): Promise<string | null> {
  try {
    const holder = await fileSystem.readText({ path, symlinkPolicy: SymlinkPolicy.Follow });
    const { modifiedMilliseconds } = await fileSystem.statOf({ path });
    return clock() - modifiedMilliseconds > staleMilliseconds ? holder : null;
  } catch (error) {
    if (isMissingFile({ error })) return null;
    throw error;
  }
}

async function tryCreate({ path, token, fileSystem }: { path: string; token: string; fileSystem: FileSystem }): Promise<boolean> {
  try {
    await fileSystem.writeText({
      path,
      text: token,
      mode: FILE_MODE,
      disposition: WriteDisposition.ExclusiveCreate,
      symlinkPolicy: SymlinkPolicy.Refuse,
    });
    return true;
  } catch (error) {
    if (isExistingFile({ error })) return false;
    throw error;
  }
}

async function touch({ path, at, fileSystem }: { path: string; at: Date; fileSystem: FileSystem }): Promise<void> {
  await fileSystem.setModifiedTime({ path, at }).catch((error: unknown) => {
    if (!isMissingFile({ error })) throw error;
  });
}

async function release({ path, token, fileSystem }: { path: string; token: string; fileSystem: FileSystem }): Promise<void> {
  try {
    if ((await fileSystem.readText({ path, symlinkPolicy: SymlinkPolicy.Follow })) !== token) return;
    await fileSystem.remove({ path });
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
  fileSystem,
}: {
  guardPath: string;
  staleMilliseconds: number;
  retryMilliseconds: number;
  clock: () => number;
  fileSystem: FileSystem;
}): Promise<void> {
  const deadGuard = await staleHolderOf({ path: guardPath, staleMilliseconds, clock, fileSystem });
  if (deadGuard === null) return nodePauseOf()({ milliseconds: retryMilliseconds, signal: NEVER_ABORTED_SIGNAL });
  await fileSystem.remove({ path: guardPath });
}

// NB ADR 0011: a stale lock is taken over under a takeover guard that only one process holds; the holder removes the lock only if it still holds the stale token it checked, so a fresh lock is never removed and two takeovers never both create one.
async function takeOver({ options, staleHolder }: { options: LockOptions; staleHolder: string }): Promise<boolean> {
  const { path, staleMilliseconds, retryMilliseconds, beforeTakeOver, clock, random, fileSystem } = options;
  await beforeTakeOver();
  const guardPath = `${path}.${TAKEOVER_SUFFIX}`;
  const guardToken = random.uuid();
  const isGuarded = await tryCreate({ path: guardPath, token: guardToken, fileSystem });
  if (!isGuarded) {
    await waitForGuard({ guardPath, staleMilliseconds, retryMilliseconds, clock, fileSystem });
    return false;
  }
  let isRemoved = false;
  try {
    const isStillStale = (await staleHolderOf({ path, staleMilliseconds, clock, fileSystem })) === staleHolder;
    if (isStillStale) {
      await fileSystem.remove({ path });
      isRemoved = true;
    }
  } catch (error) {
    if (!isMissingFile({ error })) throw error;
  } finally {
    await release({ path: guardPath, token: guardToken, fileSystem });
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
  const { path, staleMilliseconds, retryMilliseconds, timeoutMilliseconds, clock, fileSystem } = options;
  if (await tryCreate({ path, token, fileSystem })) return { isTakenOver: false };
  const isTimedOut = clock() - startedAt > timeoutMilliseconds;
  if (isTimedOut) throw new CommandFailure({ key: OutputTextKey.SessionLockBusy, values: {} });
  const staleHolder = await staleHolderOf({ path, staleMilliseconds, clock, fileSystem });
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
  fileSystem,
  staleMilliseconds = SESSION_LOCK_STALE_MILLISECONDS,
  retryMilliseconds = SESSION_LOCK_RETRY_MILLISECONDS,
  timeoutMilliseconds = SESSION_LOCK_TIMEOUT_MILLISECONDS,
  beforeTakeOver = async () => undefined,
  touchFile = (target) => touch({ ...target, fileSystem }),
  clock,
  random,
}: {
  path: string;
  fileSystem: FileSystem;
  staleMilliseconds?: number;
  retryMilliseconds?: number;
  timeoutMilliseconds?: number;
  beforeTakeOver?: () => Promise<void>;
  touchFile?: (target: { path: string; at: Date }) => Promise<void>;
  clock: () => number;
  random: Random;
}): SessionLock {
  const options = { path, fileSystem, staleMilliseconds, retryMilliseconds, timeoutMilliseconds, beforeTakeOver, touchFile, clock, random };
  return {
    async run(work) {
      await fileSystem.makeDirectory({ path: dirname(path), mode: DIRECTORY_MODE });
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
        await release({ path, token, fileSystem });
      }
    },
  };
}

export function homeDirectoryOrFailure({ homeDirectory }: { homeDirectory: HomeDirectory }): string {
  const path = homeDirectory.path();
  if (path === null) throw new CommandFailure({ key: OutputTextKey.NoHomeDirectory, values: {} });
  return path;
}

function processLockPathOf({ homeDirectory }: { homeDirectory: HomeDirectory }): string {
  return join(homeDirectoryOrFailure({ homeDirectory }), ...SESSION_LOCK_DIRECTORY, SESSION_LOCK_FILE);
}

export function createProcessLock({
  clock,
  random,
  fileSystem,
  homeDirectory,
}: {
  clock: () => number;
  random: Random;
  fileSystem: FileSystem;
  homeDirectory: HomeDirectory;
}): SessionLock {
  return {
    async run(work) {
      return createFileLock({ path: processLockPathOf({ homeDirectory }), fileSystem, clock, random }).run(work);
    },
  };
}
