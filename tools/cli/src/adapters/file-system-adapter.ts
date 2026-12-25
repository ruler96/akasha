import { appendFile, chmod, mkdir, mkdtemp, open, readdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { join } from 'node:path';
import { SymlinkPolicy, WriteDisposition, type FileSystem } from '@akasha/core';

const DISPOSITION_FLAGS: Record<WriteDisposition, number> = {
  [WriteDisposition.Truncate]: constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC,
  [WriteDisposition.ExclusiveCreate]: constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_EXCL,
  [WriteDisposition.Append]: constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND,
};

function noFollowFlagOf({ symlinkPolicy }: { symlinkPolicy: SymlinkPolicy }): number {
  return symlinkPolicy === SymlinkPolicy.Refuse ? constants.O_NOFOLLOW : 0;
}

export function nodeFileSystemOf(): FileSystem {
  return {
    readText: ({ path, symlinkPolicy }) =>
      readFile(path, { encoding: 'utf8', flag: constants.O_RDONLY | noFollowFlagOf({ symlinkPolicy }) }),
    readBytes: async ({ path, symlinkPolicy }) =>
      new Uint8Array(await readFile(path, { flag: constants.O_RDONLY | noFollowFlagOf({ symlinkPolicy }) })),
    readRange: async ({ path, offset, length, symlinkPolicy }) => {
      const handle = await open(path, constants.O_RDONLY | noFollowFlagOf({ symlinkPolicy }));
      try {
        const buffer = Buffer.alloc(length);
        const { bytesRead } = await handle.read(buffer, 0, length, offset);
        return new Uint8Array(buffer.subarray(0, bytesRead));
      } finally {
        await handle.close();
      }
    },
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
    remove: ({ path }) => rm(path, { force: true }),
    removeTree: ({ path }) => rm(path, { recursive: true, force: true }),
    rename: ({ from, to }) => rename(from, to),
  };
}
