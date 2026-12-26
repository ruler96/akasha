import { SymlinkPolicy, WriteDisposition, type FileSystem } from '@akasha/core';

const WORKSPACE_PREFIX = 'recall-eval-';
const DEFAULT_FILE_MODE = 0o600;

export type Workspace = {
  create: () => Promise<string>;
  read: (input: { path: string }) => Promise<string>;
  write: (input: { path: string; text: string; mode?: number }) => Promise<void>;
  permissionsOf: (input: { path: string }) => Promise<number>;
  remove: (input: { path: string }) => Promise<void>;
};

export function workspaceOf({ fileSystem }: { fileSystem: FileSystem }): Workspace {
  return {
    create: () => fileSystem.makeTemporaryDirectory({ parent: fileSystem.temporaryParent(), prefix: WORKSPACE_PREFIX }),
    read: ({ path }) => fileSystem.readText({ path, symlinkPolicy: SymlinkPolicy.Follow }),
    write: ({ path, text, mode = DEFAULT_FILE_MODE }) =>
      fileSystem.writeText({ path, text, mode, disposition: WriteDisposition.Truncate, symlinkPolicy: SymlinkPolicy.Follow }),
    permissionsOf: async ({ path }) => (await fileSystem.statOf({ path })).mode,
    remove: ({ path }) => fileSystem.removeTree({ path }),
  };
}
