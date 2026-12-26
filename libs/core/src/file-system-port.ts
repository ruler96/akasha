import type { FileEntry, FileStatus } from './types/file-system.types';
import type { SymlinkPolicy, WriteDisposition, DigestAlgorithm } from './file-system';

export type FileSystem = {
  readText: ({ path, symlinkPolicy }: { path: string; symlinkPolicy: SymlinkPolicy }) => Promise<string>;
  readTextIfPresent: ({ path, symlinkPolicy }: { path: string; symlinkPolicy: SymlinkPolicy }) => Promise<string | null>;
  readBytes: ({ path, symlinkPolicy }: { path: string; symlinkPolicy: SymlinkPolicy }) => Promise<Uint8Array>;
  readRange: ({
    path,
    offset,
    length,
    symlinkPolicy,
  }: {
    path: string;
    offset: number;
    length: number;
    symlinkPolicy: SymlinkPolicy;
  }) => Promise<Uint8Array>;
  statOf: ({ path }: { path: string }) => Promise<FileStatus>;
  statIfPresent: ({ path }: { path: string }) => Promise<FileStatus | null>;
  realPathOf: ({ path }: { path: string }) => Promise<string>;
  existsOf: ({ path }: { path: string }) => Promise<boolean>;
  linesOf: ({ path, symlinkPolicy }: { path: string; symlinkPolicy: SymlinkPolicy }) => AsyncIterable<string>;
  writeText: ({
    path,
    text,
    mode,
    disposition,
    symlinkPolicy,
  }: {
    path: string;
    text: string;
    mode: number;
    disposition: WriteDisposition;
    symlinkPolicy: SymlinkPolicy;
  }) => Promise<void>;
  writeBytes: ({
    path,
    bytes,
    mode,
    disposition,
    symlinkPolicy,
  }: {
    path: string;
    bytes: Uint8Array;
    mode: number;
    disposition: WriteDisposition;
    symlinkPolicy: SymlinkPolicy;
  }) => Promise<void>;
  setMode: ({ path, mode }: { path: string; mode: number }) => Promise<void>;
  setModifiedTime: ({ path, at }: { path: string; at: Date }) => Promise<void>;
  setModifiedTimeIfPresent: ({ path, at }: { path: string; at: Date }) => Promise<boolean>;
  makeDirectory: ({ path, mode }: { path: string; mode: number | null }) => Promise<void>;
  makeTemporaryDirectory: ({ parent, prefix }: { parent: string; prefix: string }) => Promise<string>;
  temporaryParent: () => string;
  listNames: ({ path }: { path: string }) => Promise<string[]>;
  listNamesIfPresent: ({ path }: { path: string }) => Promise<string[] | null>;
  entriesOf: ({ path }: { path: string }) => Promise<FileEntry[]>;
  digestOf: ({ path, algorithm }: { path: string; algorithm: DigestAlgorithm }) => Promise<string>;
  remove: ({ path }: { path: string }) => Promise<void>;
  removeTree: ({ path }: { path: string }) => Promise<void>;
  rename: ({ from, to }: { from: string; to: string }) => Promise<void>;
};
