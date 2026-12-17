import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  SESSION_LOCK_DIRECTORY,
  SESSION_LOCK_FILE,
  SESSION_LOCK_RETRY_MILLISECONDS,
  SESSION_LOCK_STALE_MILLISECONDS,
  SESSION_LOCK_TIMEOUT_MESSAGE,
  SESSION_LOCK_TIMEOUT_MILLISECONDS,
} from './auth-constants';
import { DIRECTORY_MODE, FILE_MODE } from './constants';
import { isMissingFile } from './file-errors';

export type SessionLock = { run: <Result>(work: () => Promise<Result>) => Promise<Result> };

type LockOptions = {
  path: string;
  staleMilliseconds: number;
  retryMilliseconds: number;
  timeoutMilliseconds: number;
  beforeTakeOver: () => Promise<void>;
};

const FILE_EXISTS_CODE = 'EEXIST';
const EXCLUSIVE_CREATE_FLAG = 'wx';
const TOMBSTONE_SUFFIX = 'stale';

function isExistingFile({ error }: { error: unknown }): boolean {
  return error instanceof Error && 'code' in error && error.code === FILE_EXISTS_CODE;
}

function pause({ milliseconds }: { milliseconds: number }): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function staleHolderOf({ path, staleMilliseconds }: { path: string; staleMilliseconds: number }): Promise<string | null> {
  try {
    const holder = await readFile(path, 'utf8');
    const { mtimeMs } = await stat(path);
    return Date.now() - mtimeMs > staleMilliseconds ? holder : null;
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

async function release({ path, token }: { path: string; token: string }): Promise<void> {
  try {
    if ((await readFile(path, 'utf8')) !== token) return;
    await rm(path, { force: true });
  } catch (error) {
    if (isMissingFile({ error })) return;
    throw error;
  }
}

// NB ADR 0011: a stale lock is taken over by renaming it to a unique tombstone, which only one process can do, so two takeovers never both remove it and then both create a lock; a tombstone that holds another token than the stale one checked is a fresh lock taken by mistake and is put back.
async function takeOver({
  path,
  staleHolder,
  beforeTakeOver,
}: {
  path: string;
  staleHolder: string;
  beforeTakeOver: () => Promise<void>;
}): Promise<void> {
  await beforeTakeOver();
  const tombstone = `${path}.${randomUUID()}.${TOMBSTONE_SUFFIX}`;
  try {
    await rename(path, tombstone);
  } catch (error) {
    if (isMissingFile({ error })) return;
    throw error;
  }
  const taken = await readFile(tombstone, 'utf8');
  if (taken !== staleHolder) await tryCreate({ path, token: taken });
  await rm(tombstone, { force: true });
}

async function acquire({ options, startedAt, token }: { options: LockOptions; startedAt: number; token: string }): Promise<void> {
  const { path, staleMilliseconds, retryMilliseconds, timeoutMilliseconds, beforeTakeOver } = options;
  if (await tryCreate({ path, token })) return;
  const isTimedOut = Date.now() - startedAt > timeoutMilliseconds;
  if (isTimedOut) throw new Error(SESSION_LOCK_TIMEOUT_MESSAGE);
  const staleHolder = await staleHolderOf({ path, staleMilliseconds });
  if (staleHolder === null) await pause({ milliseconds: retryMilliseconds });
  else await takeOver({ path, staleHolder, beforeTakeOver });
  return acquire({ options, startedAt, token });
}

// NB ADR 0011: the refresh token rotates on every use, so the read of the Keychain, the refresh and the write of the new token run under one lock shared by every akasha process of the user.
export function createFileLock({
  path,
  staleMilliseconds = SESSION_LOCK_STALE_MILLISECONDS,
  retryMilliseconds = SESSION_LOCK_RETRY_MILLISECONDS,
  timeoutMilliseconds = SESSION_LOCK_TIMEOUT_MILLISECONDS,
  beforeTakeOver = async () => undefined,
}: {
  path: string;
  staleMilliseconds?: number;
  retryMilliseconds?: number;
  timeoutMilliseconds?: number;
  beforeTakeOver?: () => Promise<void>;
}): SessionLock {
  const options = { path, staleMilliseconds, retryMilliseconds, timeoutMilliseconds, beforeTakeOver };
  return {
    async run(work) {
      await mkdir(dirname(path), { recursive: true, mode: DIRECTORY_MODE });
      const token = randomUUID();
      await acquire({ options, startedAt: Date.now(), token });
      try {
        return await work();
      } finally {
        await release({ path, token });
      }
    },
  };
}

export function createProcessLock(): SessionLock {
  return createFileLock({ path: join(homedir(), ...SESSION_LOCK_DIRECTORY, SESSION_LOCK_FILE) });
}
