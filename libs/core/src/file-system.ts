export enum SymlinkPolicy {
  Follow = 'follow',
  Refuse = 'refuse',
}

export enum WriteDisposition {
  Truncate = 'truncate',
  ExclusiveCreate = 'exclusive-create',
  Append = 'append',
}

export enum FileEntryKind {
  File = 'file',
  Directory = 'directory',
  Other = 'other',
}

export enum DigestAlgorithm {
  Sha256 = 'sha256',
}

export type FileEntry = { name: string; kind: FileEntryKind };

type FileStatus = { size: number; modifiedMilliseconds: number };

export type FileSystem = {
  readText: ({ path, symlinkPolicy }: { path: string; symlinkPolicy: SymlinkPolicy }) => Promise<string>;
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
  makeDirectory: ({ path, mode }: { path: string; mode: number | null }) => Promise<void>;
  makeTemporaryDirectory: ({ parent, prefix }: { parent: string; prefix: string }) => Promise<string>;
  temporaryParent: () => string;
  listNames: ({ path }: { path: string }) => Promise<string[]>;
  entriesOf: ({ path }: { path: string }) => Promise<FileEntry[]>;
  digestOf: ({ path, algorithm }: { path: string; algorithm: DigestAlgorithm }) => Promise<string>;
  remove: ({ path }: { path: string }) => Promise<void>;
  removeTree: ({ path }: { path: string }) => Promise<void>;
  rename: ({ from, to }: { from: string; to: string }) => Promise<void>;
};
