import { createHash } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import {
  access,
  chmod,
  mkdir,
  mkdtemp,
  open,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  utimes,
  writeFile,
  type FileHandle,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import {
  DIGEST_CHUNK_BYTES,
  DigestAlgorithm,
  FileEntryKind,
  PERMISSION_BITS_MASK,
  SymlinkPolicy,
  WriteDisposition,
  type FileStatus,
  type FileSystem,
} from '@akasha/core';

const MISSING_FILE_CODE = 'ENOENT';

function isMissingFile({ error }: { error: unknown }): boolean {
  return error instanceof Error && 'code' in error && error.code === MISSING_FILE_CODE;
}

async function presentOrNull<Result>({ read }: { read: () => Promise<Result> }): Promise<Result | null> {
  try {
    return await read();
  } catch (error) {
    if (isMissingFile({ error })) return null;
    throw error;
  }
}

async function statusOf({ path }: { path: string }): Promise<FileStatus> {
  const { size, mtimeMs, mode } = await stat(path);
  return { size, modifiedMilliseconds: mtimeMs, mode: mode & PERMISSION_BITS_MASK };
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

async function* linesOfFile({ path, symlinkPolicy }: { path: string; symlinkPolicy: SymlinkPolicy }): AsyncGenerator<string> {
  const handle: FileHandle = await open(path, constants.O_RDONLY | noFollowFlagOf({ symlinkPolicy }));
  try {
    yield* createInterface({ input: handle.createReadStream({ encoding: 'utf8' }), crlfDelay: Infinity });
  } finally {
    await handle.close();
  }
}

export function nodeFileSystemOf(): FileSystem {
  return {
    readText: ({ path, symlinkPolicy }) =>
      readFile(path, { encoding: 'utf8', flag: constants.O_RDONLY | noFollowFlagOf({ symlinkPolicy }) }),
    readTextIfPresent: ({ path, symlinkPolicy }) =>
      presentOrNull({
        read: () => readFile(path, { encoding: 'utf8', flag: constants.O_RDONLY | noFollowFlagOf({ symlinkPolicy }) }),
      }),
    readBytes: async ({ path, symlinkPolicy }) =>
      Uint8Array.from(await readFile(path, { flag: constants.O_RDONLY | noFollowFlagOf({ symlinkPolicy }) })),
    readRange: ({ path, offset, length, symlinkPolicy }) => rangeOf({ path, offset, length, symlinkPolicy }),
    statOf: ({ path }) => statusOf({ path }),
    statIfPresent: ({ path }) => presentOrNull({ read: () => statusOf({ path }) }),
    realPathOf: ({ path }) => realpath(path),
    existsOf: ({ path }) =>
      access(path).then(
        () => true,
        () => false,
      ),
    writeText: ({ path, text, mode, disposition, symlinkPolicy }) =>
      writeFile(path, text, { mode, flag: DISPOSITION_FLAGS[disposition] | noFollowFlagOf({ symlinkPolicy }) }),
    writeBytes: ({ path, bytes, mode, disposition, symlinkPolicy }) =>
      writeFile(path, bytes, { mode, flag: DISPOSITION_FLAGS[disposition] | noFollowFlagOf({ symlinkPolicy }) }),
    setMode: ({ path, mode }) => chmod(path, mode),
    setModifiedTime: ({ path, at }) => utimes(path, at, at),
    setModifiedTimeIfPresent: async ({ path, at }) => {
      const isPresent = await presentOrNull({ read: () => utimes(path, at, at).then(() => true) });
      return isPresent === true;
    },
    makeDirectory: async ({ path, mode }) => {
      await mkdir(path, mode === null ? { recursive: true } : { recursive: true, mode });
    },
    makeTemporaryDirectory: ({ parent, prefix }) => mkdtemp(join(parent, prefix)),
    temporaryParent: () => tmpdir(),
    listNames: ({ path }) => readdir(path),
    listNamesIfPresent: ({ path }) => presentOrNull({ read: () => readdir(path) }),
    entriesOf: async ({ path }) =>
      (await readdir(path, { withFileTypes: true })).map((entry) => ({
        name: entry.name,
        kind: kindOfEntry({ isFile: entry.isFile(), isDirectory: entry.isDirectory() }),
      })),
    linesOf: ({ path, symlinkPolicy }) => linesOfFile({ path, symlinkPolicy }),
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
