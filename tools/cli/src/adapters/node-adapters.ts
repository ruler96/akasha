import { withTimeoutSignal, type Fetcher, type RetryAdapters, type TimeoutSignal } from '@akasha/client';
import {
  DigestAlgorithm,
  FileEntryKind,
  SymlinkPolicy,
  WriteDisposition,
  systemClock,
  type Environment,
  type FileSystem,
  type HomeDirectory,
  type Pause,
  type Repeat,
  type Timer,
} from '@akasha/core';
import { createHash } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import { chmod, mkdir, mkdtemp, open, readdir, readFile, rename, rm, stat, utimes, writeFile, type FileHandle } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const DIGEST_CHUNK_BYTES = 64 * 1024;

export function nodeHomeDirectoryOf(): HomeDirectory {
  return {
    path: () => {
      try {
        return homedir();
      } catch {
        return null;
      }
    },
  };
}

export function nodeEnvironmentOf(): Environment {
  return {
    valueOf: ({ name }) => {
      const value = process.env[name];
      if (value === undefined) return null;
      return value;
    },
  };
}

export function nodePauseOf(): Pause {
  return ({ milliseconds, signal }) => delay(milliseconds, undefined, { signal });
}

export function nodeTimerOf(): Timer {
  return ({ milliseconds, onElapsed }) => {
    const timer = setTimeout(onElapsed, milliseconds);
    return { cancel: () => clearTimeout(timer) };
  };
}

export function nodeRepeatOf(): Repeat {
  return ({ milliseconds, run }) => {
    const timer = setInterval(run, milliseconds);
    return { cancel: () => clearInterval(timer) };
  };
}

export function nodeFetcher(): Fetcher {
  const timeoutSignal: TimeoutSignal = ({ milliseconds }) => AbortSignal.timeout(milliseconds);
  return withTimeoutSignal({ fetcher: fetch, timeoutSignal });
}

export function nodeRetryAdapters(): RetryAdapters {
  return { pause: nodePauseOf(), jitter: Math.random, clock: systemClock.now };
}

const DISPOSITION_FLAGS: Record<WriteDisposition, number> = {
  [WriteDisposition.Truncate]: constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC,
  [WriteDisposition.ExclusiveCreate]: constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_EXCL,
  [WriteDisposition.Append]: constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND,
};

function noFollowFlagOf({ symlinkPolicy }: { symlinkPolicy: SymlinkPolicy }): number {
  return symlinkPolicy === SymlinkPolicy.Refuse ? constants.O_NOFOLLOW : 0;
}

function kindOfEntry({ isFile, isDirectory }: { isFile: boolean; isDirectory: boolean }): FileEntryKind {
  if (isFile) return FileEntryKind.File;
  if (isDirectory) return FileEntryKind.Directory;
  return FileEntryKind.Other;
}

async function rangeOf({
  path,
  offset,
  length,
  symlinkPolicy,
}: {
  path: string;
  offset: number;
  length: number;
  symlinkPolicy: SymlinkPolicy;
}): Promise<Uint8Array> {
  const handle: FileHandle = await open(path, constants.O_RDONLY | noFollowFlagOf({ symlinkPolicy }));
  try {
    const range = Buffer.alloc(length);
    const { bytesRead } = await handle.read(range, 0, length, offset);
    return Uint8Array.from(range.subarray(0, bytesRead));
  } finally {
    await handle.close();
  }
}

export function nodeFileSystemOf(): FileSystem {
  return {
    readText: ({ path, symlinkPolicy }) =>
      readFile(path, { encoding: 'utf8', flag: constants.O_RDONLY | noFollowFlagOf({ symlinkPolicy }) }),
    readBytes: async ({ path, symlinkPolicy }) =>
      Uint8Array.from(await readFile(path, { flag: constants.O_RDONLY | noFollowFlagOf({ symlinkPolicy }) })),
    readRange: ({ path, offset, length, symlinkPolicy }) => rangeOf({ path, offset, length, symlinkPolicy }),
    statOf: async ({ path }) => {
      const { size, mtimeMs } = await stat(path);
      return { size, modifiedMilliseconds: mtimeMs };
    },
    writeText: ({ path, text, mode, disposition, symlinkPolicy }) =>
      writeFile(path, text, { mode, flag: DISPOSITION_FLAGS[disposition] | noFollowFlagOf({ symlinkPolicy }) }),
    writeBytes: ({ path, bytes, mode, disposition, symlinkPolicy }) =>
      writeFile(path, bytes, { mode, flag: DISPOSITION_FLAGS[disposition] | noFollowFlagOf({ symlinkPolicy }) }),
    setMode: ({ path, mode }) => chmod(path, mode),
    setModifiedTime: ({ path, at }) => utimes(path, at, at),
    makeDirectory: async ({ path, mode }) => {
      await mkdir(path, mode === null ? { recursive: true } : { recursive: true, mode });
    },
    makeTemporaryDirectory: ({ parent, prefix }) => mkdtemp(join(parent, prefix)),
    listNames: ({ path }) => readdir(path),
    entriesOf: async ({ path }) =>
      (await readdir(path, { withFileTypes: true })).map((entry) => ({
        name: entry.name,
        kind: kindOfEntry({ isFile: entry.isFile(), isDirectory: entry.isDirectory() }),
      })),
    digestOf: async ({ path, algorithm }) => {
      const hash = createHash(algorithm);
      for await (const chunk of createReadStream(path, { highWaterMark: DIGEST_CHUNK_BYTES })) hash.update(chunk);
      return hash.digest('hex');
    },
    remove: ({ path }) => rm(path, { force: true }),
    removeTree: ({ path }) => rm(path, { recursive: true, force: true }),
    rename: ({ from, to }) => rename(from, to),
  };
}
