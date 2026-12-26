import { DIRECTORY_MODE } from '../src/constants';
import { DigestAlgorithm, FileEntryKind, WriteDisposition } from '../src/file-system';
import type { FileSystem } from '../src/file-system-port';
import type { FileEntry } from '../src/types/file-system.types';

const ROOT_DIRECTORY = '/';
const TEMPORARY_PARENT = ROOT_DIRECTORY;
const SEPARATOR = '/';
const EXISTS_CODE = 'EEXIST';
const MISSING_CODE = 'ENOENT';

type FakeFile = { bytes: Uint8Array; mode: number; modifiedMilliseconds: number };

const ENCODER = new TextEncoder();
const DECODER = new TextDecoder();
const LINE_BREAK_PATTERN = /\r?\n/;
const SUBTLE_DIGEST_NAMES: Record<DigestAlgorithm, string> = { [DigestAlgorithm.Sha256]: 'SHA-256' };
const HEX_RADIX = 16;
const HEX_WIDTH = 2;

function errorWithCodeOf({ code, message }: { code: string; message: string }): NodeJS.ErrnoException {
  return Object.assign(new Error(message), { code });
}

function parentOf({ path }: { path: string }): string {
  const index = path.lastIndexOf(SEPARATOR);
  return index <= 0 ? ROOT_DIRECTORY : path.slice(0, index);
}

function baseNameOf({ path }: { path: string }): string {
  return path.slice(path.lastIndexOf(SEPARATOR) + 1);
}

function isWithinOf({ child, parent }: { child: string; parent: string }): boolean {
  return child === parent || child.startsWith(`${parent}${SEPARATOR}`);
}

function movedPathOf({ path, from, to }: { path: string; from: string; to: string }): string {
  return `${to}${path.slice(from.length)}`;
}

function requireDirectory({ directories, path }: { directories: Set<string>; path: string }): void {
  if (!directories.has(path)) throw errorWithCodeOf({ code: MISSING_CODE, message: `ENOENT: no such directory, '${path}'` });
}

async function* linesOfText({ text }: { text: string }): AsyncGenerator<string> {
  const lines = text.split(LINE_BREAK_PATTERN);
  if (lines.at(-1) === '') lines.pop();
  yield* lines;
}

function requireFile({ files, path }: { files: Map<string, FakeFile>; path: string }): FakeFile {
  const file = files.get(path);
  if (file === undefined) throw errorWithCodeOf({ code: MISSING_CODE, message: `ENOENT: no such file, '${path}'` });
  return file;
}

function kindOfEntry({ entry, files }: { entry: string; files: Map<string, FakeFile> }): FileEntryKind {
  if (files.has(entry)) return FileEntryKind.File;
  return FileEntryKind.Directory;
}

function hexOf({ buffer }: { buffer: ArrayBuffer }): string {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(HEX_RADIX).padStart(HEX_WIDTH, '0')).join('');
}

function addDirectoryWithParents({ directories, path }: { directories: Set<string>; path: string }): void {
  if (directories.has(path)) return;
  addDirectoryWithParents({ directories, path: parentOf({ path }) });
  directories.add(path);
}

export function createFakeFileSystem({ clock }: { clock: () => number }): FileSystem {
  const files = new Map<string, FakeFile>();
  const directories = new Set<string>([ROOT_DIRECTORY]);
  let temporaryCount = 0;

  const childrenOf = ({ path }: { path: string }): string[] =>
    [...files.keys(), ...directories].filter((entry) => entry !== path && parentOf({ path: entry }) === path);

  const storeBytes = ({
    path,
    bytes,
    mode,
    disposition,
  }: {
    path: string;
    bytes: Uint8Array;
    mode: number;
    disposition: WriteDisposition;
  }): void => {
    requireDirectory({ directories, path: parentOf({ path }) });
    const existing = files.get(path);
    if (disposition === WriteDisposition.ExclusiveCreate && existing !== undefined)
      throw errorWithCodeOf({ code: EXISTS_CODE, message: `EEXIST: file already exists, '${path}'` });
    const nextBytes =
      existing !== undefined && disposition === WriteDisposition.Append ? Uint8Array.from([...existing.bytes, ...bytes]) : bytes;
    files.set(path, {
      bytes: nextBytes,
      mode: existing === undefined ? mode : existing.mode,
      modifiedMilliseconds: clock(),
    });
  };

  return {
    readText: async ({ path }) => DECODER.decode(requireFile({ files, path }).bytes),
    readTextIfPresent: async ({ path }) => {
      const file = files.get(path);
      return file === undefined ? null : DECODER.decode(file.bytes);
    },
    readBytes: async ({ path }) => Uint8Array.from(requireFile({ files, path }).bytes),
    readRange: async ({ path, offset, length }) => Uint8Array.from(requireFile({ files, path }).bytes.subarray(offset, offset + length)),
    linesOf: ({ path }) => linesOfText({ text: DECODER.decode(requireFile({ files, path }).bytes) }),
    statOf: async ({ path }) => {
      const file = files.get(path);
      if (file !== undefined) return { size: file.bytes.length, modifiedMilliseconds: file.modifiedMilliseconds, mode: file.mode };
      requireDirectory({ directories, path });
      return { size: 0, modifiedMilliseconds: clock(), mode: DIRECTORY_MODE };
    },
    statIfPresent: async ({ path }) => {
      const file = files.get(path);
      if (file === undefined) return null;
      return { size: file.bytes.length, modifiedMilliseconds: file.modifiedMilliseconds, mode: file.mode };
    },
    realPathOf: async ({ path }) => path,
    existsOf: async ({ path }) => files.has(path) || directories.has(path),
    writeText: async ({ path, text, mode, disposition }) => storeBytes({ path, bytes: ENCODER.encode(text), mode, disposition }),
    writeBytes: async ({ path, bytes, mode, disposition }) => storeBytes({ path, bytes, mode, disposition }),
    setMode: async ({ path, mode }) => {
      if (directories.has(path)) return;
      files.set(path, { ...requireFile({ files, path }), mode });
    },
    setModifiedTime: async ({ path, at }) => {
      files.set(path, { ...requireFile({ files, path }), modifiedMilliseconds: at.getTime() });
    },
    setModifiedTimeIfPresent: async ({ path, at }) => {
      const file = files.get(path);
      if (file === undefined) return false;
      files.set(path, { ...file, modifiedMilliseconds: at.getTime() });
      return true;
    },
    makeDirectory: async ({ path }) => {
      addDirectoryWithParents({ directories, path });
    },
    makeTemporaryDirectory: async ({ parent, prefix }) => {
      requireDirectory({ directories, path: parent });
      temporaryCount += 1;
      const path = `${parent}${SEPARATOR}${prefix}${temporaryCount}`;
      directories.add(path);
      return path;
    },
    temporaryParent: () => TEMPORARY_PARENT,
    listNames: async ({ path }) => {
      requireDirectory({ directories, path });
      return childrenOf({ path }).map((entry) => baseNameOf({ path: entry }));
    },
    listNamesIfPresent: async ({ path }) => {
      if (!directories.has(path)) return null;
      return childrenOf({ path }).map((entry) => baseNameOf({ path: entry }));
    },
    entriesOf: async ({ path }): Promise<FileEntry[]> => {
      requireDirectory({ directories, path });
      return childrenOf({ path }).map((entry) => ({ name: baseNameOf({ path: entry }), kind: kindOfEntry({ entry, files }) }));
    },
    digestOf: async ({ path, algorithm }) =>
      hexOf({ buffer: await crypto.subtle.digest(SUBTLE_DIGEST_NAMES[algorithm], Uint8Array.from(requireFile({ files, path }).bytes)) }),
    remove: async ({ path }) => {
      files.delete(path);
    },
    removeTree: async ({ path }) => {
      [...files.keys()].filter((file) => isWithinOf({ child: file, parent: path })).forEach((file) => files.delete(file));
      [...directories]
        .filter((directory) => isWithinOf({ child: directory, parent: path }))
        .forEach((directory) => directories.delete(directory));
    },
    rename: async ({ from, to }) => {
      requireDirectory({ directories, path: parentOf({ path: to }) });
      [...files.entries()]
        .filter(([file]) => isWithinOf({ child: file, parent: from }))
        .forEach(([file, content]) => {
          files.delete(file);
          files.set(movedPathOf({ path: file, from, to }), content);
        });
      [...directories]
        .filter((directory) => isWithinOf({ child: directory, parent: from }))
        .forEach((directory) => {
          directories.delete(directory);
          directories.add(movedPathOf({ path: directory, from, to }));
        });
    },
  };
}
