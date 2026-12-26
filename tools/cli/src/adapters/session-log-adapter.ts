import { dirname, join } from 'node:path';
import { SESSION_LOCK_DIRECTORY, SESSION_LOG_FILE, SESSION_LOG_MAX_BYTES } from '../auth-constants';
import type { HomeDirectoryResolver, MissingFileCheck } from '../types/session-lock.types';
import {
  DIRECTORY_MODE,
  FILE_MODE,
  SymlinkPolicy,
  WriteDisposition,
  type AttemptFacts,
  type FileSystem,
  type HomeDirectory,
  type SessionLog,
} from '@akasha/core';

const JSON_LINE_END = '\n';
const ROTATED_SUFFIX = '.1';

async function rotateWhenOver({ path, maxBytes, fileSystem }: { path: string; maxBytes: number; fileSystem: FileSystem }): Promise<void> {
  const { size } = await fileSystem.statOf({ path });
  if (size > maxBytes) await fileSystem.rename({ from: path, to: `${path}${ROTATED_SUFFIX}` });
}

export function createSessionLog({
  path,
  pid,
  command,
  clock,
  fileSystem,
  isMissingFile,
  maxBytes = SESSION_LOG_MAX_BYTES,
}: {
  path: string;
  pid: number;
  command: string;
  clock: () => number;
  fileSystem: FileSystem;
  isMissingFile: MissingFileCheck;
  maxBytes?: number;
}): SessionLog {
  return {
    async append(facts: AttemptFacts) {
      await fileSystem.makeDirectory({ path: dirname(path), mode: DIRECTORY_MODE });
      const line = JSON.stringify({ at: new Date(clock()).toISOString(), pid, command, ...facts });
      await fileSystem.writeText({
        path,
        text: `${line}${JSON_LINE_END}`,
        mode: FILE_MODE,
        disposition: WriteDisposition.Append,
        symlinkPolicy: SymlinkPolicy.Follow,
      });
      await fileSystem.setMode({ path, mode: FILE_MODE });
      await rotateWhenOver({ path, maxBytes, fileSystem });
    },
    async tail({ lines }) {
      const text = await fileSystem.readText({ path, symlinkPolicy: SymlinkPolicy.Follow }).catch((error: unknown) => {
        if (isMissingFile({ error })) return '';
        throw error;
      });
      return text
        .split(JSON_LINE_END)
        .filter((line) => line.length > 0)
        .slice(-lines);
    },
  };
}

export function createProcessSessionLog({
  clock,
  fileSystem,
  homeDirectory,
  requiredHomeDirectoryOf,
  isMissingFile,
}: {
  clock: () => number;
  fileSystem: FileSystem;
  homeDirectory: HomeDirectory;
  requiredHomeDirectoryOf: HomeDirectoryResolver;
  isMissingFile: MissingFileCheck;
}): SessionLog {
  const processSessionLogOf = (): SessionLog =>
    createSessionLog({
      path: join(requiredHomeDirectoryOf({ homeDirectory }), ...SESSION_LOCK_DIRECTORY, SESSION_LOG_FILE),
      pid: process.pid,
      command: process.argv.slice(2, 3).join(''),
      clock,
      fileSystem,
      isMissingFile,
    });
  return {
    append: async (facts) => processSessionLogOf().append(facts),
    tail: async (target) => processSessionLogOf().tail(target),
  };
}
