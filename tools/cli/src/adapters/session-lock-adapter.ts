import {
  DIRECTORY_MODE,
  FILE_MODE,
  type Pause,
  type Repeat,
  SessionLockBusyError,
  SessionLockLostError,
  SymlinkPolicy,
  WriteDisposition,
  type FileSystem,
  type HomeDirectory,
  type Random,
  type SessionLock,
} from '@akasha/core';
import { dirname, join } from 'node:path';
import {
  SESSION_LOCK_DIRECTORY,
  SESSION_LOCK_FILE,
  SESSION_LOCK_HEARTBEATS_PER_STALE_WINDOW,
  SESSION_LOCK_RETRY_MILLISECONDS,
  SESSION_LOCK_STALE_MILLISECONDS,
  SESSION_LOCK_TIMEOUT_MILLISECONDS,
} from '../auth-constants';
import { NEVER_ABORTED_SIGNAL } from '../constants';
import type { HomeDirectoryResolver, LockOptions, MissingFileCheck } from '../types/session-lock.types';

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
  isMissingFile,
}: {
  path: string;
  staleMilliseconds: number;
  clock: () => number;
  fileSystem: FileSystem;
  isMissingFile: MissingFileCheck;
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

async function touch({
  path,
  at,
  fileSystem,
  isMissingFile,
}: {
  path: string;
  at: Date;
  fileSystem: FileSystem;
  isMissingFile: MissingFileCheck;
}): Promise<void> {
  await fileSystem.setModifiedTime({ path, at }).catch((error: unknown) => {
    if (!isMissingFile({ error })) throw error;
  });
}

async function release({
  path,
  token,
  fileSystem,
  isMissingFile,
}: {
  path: string;
  token: string;
  fileSystem: FileSystem;
  isMissingFile: MissingFileCheck;
}): Promise<void> {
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
  isMissingFile,
  pause,
}: {
  guardPath: string;
  pause: Pause;
  staleMilliseconds: number;
  retryMilliseconds: number;
  clock: () => number;
  fileSystem: FileSystem;
  isMissingFile: MissingFileCheck;
}): Promise<void> {
  const deadGuard = await staleHolderOf({ path: guardPath, staleMilliseconds, clock, fileSystem, isMissingFile });
  if (deadGuard === null) return pause({ milliseconds: retryMilliseconds, signal: NEVER_ABORTED_SIGNAL });
  await fileSystem.remove({ path: guardPath });
}

async function takeOver({ options, staleHolder }: { options: LockOptions; staleHolder: string }): Promise<boolean> {
  const { path, staleMilliseconds, retryMilliseconds, beforeTakeOver, clock, random, fileSystem, isMissingFile, pause } = options;
  await beforeTakeOver();
  const guardPath = `${path}.${TAKEOVER_SUFFIX}`;
  const guardToken = random.uuid();
  const isGuarded = await tryCreate({ path: guardPath, token: guardToken, fileSystem });
  if (!isGuarded) {
    await waitForGuard({ guardPath, staleMilliseconds, retryMilliseconds, clock, fileSystem, isMissingFile, pause });
    return false;
  }
  let isRemoved = false;
  try {
    const isStillStale = (await staleHolderOf({ path, staleMilliseconds, clock, fileSystem, isMissingFile })) === staleHolder;
    if (isStillStale) {
      await fileSystem.remove({ path });
      isRemoved = true;
    }
  } catch (error) {
    if (!isMissingFile({ error })) throw error;
  } finally {
    await release({ path: guardPath, token: guardToken, fileSystem, isMissingFile });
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
  const { path, staleMilliseconds, retryMilliseconds, timeoutMilliseconds, clock, fileSystem, isMissingFile, pause } = options;
  if (await tryCreate({ path, token, fileSystem })) return { isTakenOver: false };
  const isTimedOut = clock() - startedAt > timeoutMilliseconds;
  if (isTimedOut) throw new SessionLockBusyError();
  const staleHolder = await staleHolderOf({ path, staleMilliseconds, clock, fileSystem, isMissingFile });
  if (staleHolder === null) {
    await pause({ milliseconds: retryMilliseconds, signal: NEVER_ABORTED_SIGNAL });
    return acquire({ options, startedAt, token });
  }
  const isRemoved = await takeOver({ options, staleHolder });
  const acquired = await acquire({ options, startedAt, token });
  return { isTakenOver: isRemoved || acquired.isTakenOver };
}

export function createFileLock({
  path,
  fileSystem,
  isMissingFile,
  staleMilliseconds = SESSION_LOCK_STALE_MILLISECONDS,
  retryMilliseconds = SESSION_LOCK_RETRY_MILLISECONDS,
  timeoutMilliseconds = SESSION_LOCK_TIMEOUT_MILLISECONDS,
  beforeTakeOver = async () => undefined,
  touchFile = (target) => touch({ ...target, fileSystem, isMissingFile }),
  clock,
  random,
  pause,
  repeat,
}: {
  path: string;
  fileSystem: FileSystem;
  isMissingFile: MissingFileCheck;
  pause: Pause;
  repeat: Repeat;
  staleMilliseconds?: number;
  retryMilliseconds?: number;
  timeoutMilliseconds?: number;
  beforeTakeOver?: () => Promise<void>;
  touchFile?: (target: { path: string; at: Date }) => Promise<void>;
  clock: () => number;
  random: Random;
}): SessionLock {
  const options = {
    path,
    fileSystem,
    isMissingFile,
    pause,
    repeat,
    staleMilliseconds,
    retryMilliseconds,
    timeoutMilliseconds,
    beforeTakeOver,
    touchFile,
    clock,
    random,
  };
  return {
    async run(work) {
      await fileSystem.makeDirectory({ path: dirname(path), mode: DIRECTORY_MODE });
      const token = random.uuid();
      const startedAt = clock();
      const { isTakenOver } = await acquire({ options, startedAt, token });
      let heartbeatFailure: unknown = null;
      const heartbeat = repeat({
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
        if (heartbeatFailure !== null) throw new SessionLockLostError({ cause: heartbeatFailure });
        return result;
      } finally {
        heartbeat.cancel();
        await release({ path, token, fileSystem, isMissingFile });
      }
    },
  };
}

export function createProcessLock({
  clock,
  random,
  fileSystem,
  homeDirectory,
  requiredHomeDirectoryOf,
  isMissingFile,
  pause,
  repeat,
}: {
  clock: () => number;
  random: Random;
  fileSystem: FileSystem;
  homeDirectory: HomeDirectory;
  requiredHomeDirectoryOf: HomeDirectoryResolver;
  isMissingFile: MissingFileCheck;
  pause: Pause;
  repeat: Repeat;
}): SessionLock {
  return {
    async run(work) {
      const path = join(requiredHomeDirectoryOf({ homeDirectory }), ...SESSION_LOCK_DIRECTORY, SESSION_LOCK_FILE);
      return createFileLock({ path, fileSystem, isMissingFile, clock, random, pause, repeat }).run(work);
    },
  };
}
