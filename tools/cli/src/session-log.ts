import { dirname, join } from 'node:path';
import { DIRECTORY_MODE, FILE_MODE } from '@akasha/client';
import { SESSION_LOCK_DIRECTORY, SESSION_LOG_FILE, SESSION_LOG_MAX_BYTES } from './auth-constants';
import { outputTemplateOf, OutputTextKey } from '@akasha/core';
import { errorTextOf } from './command-failure';
import { isMissingFile } from './file-errors';
import { homeDirectoryOrFailure } from './session-lock';
import { SymlinkPolicy, WriteDisposition, type FileSystem } from './file-system-port';
import type { HomeDirectory } from './home-directory-port';

export enum LockState {
  Held = 'held',
  TakenOver = 'taken-over',
}

export enum KeychainWriteOutcome {
  Ok = 'ok',
  Failed = 'failed',
  Skipped = 'skipped',
}

export enum RefreshTimeout {
  Timeout = 'timeout',
}

export type AttemptFacts = {
  lockWaitMilliseconds: number;
  lockState: LockState;
  answer: number | RefreshTimeout | null;
  keychainWrite: KeychainWriteOutcome;
  elapsedMilliseconds: number;
};

export type SessionLog = {
  append: (facts: AttemptFacts) => Promise<void>;
  tail: (target: { lines: number }) => Promise<string[]>;
};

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
  maxBytes = SESSION_LOG_MAX_BYTES,
}: {
  path: string;
  pid: number;
  command: string;
  clock: () => number;
  fileSystem: FileSystem;
  maxBytes?: number;
}): SessionLog {
  return {
    async append(facts) {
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

export function reportingFailures({
  log,
  report,
  locale,
}: {
  log: SessionLog;
  report: (message: string) => void;
  locale: string;
}): SessionLog {
  return {
    append: (facts) =>
      log.append(facts).catch((error: unknown) => {
        report(
          outputTemplateOf({ key: OutputTextKey.SessionLogNotWritten, locale, values: { reason: errorTextOf({ error, locale }) } }).text,
        );
      }),
    tail: (target) => log.tail(target),
  };
}

function processSessionLogOf({
  clock,
  fileSystem,
  homeDirectory,
}: {
  clock: () => number;
  fileSystem: FileSystem;
  homeDirectory: HomeDirectory;
}): SessionLog {
  return createSessionLog({
    path: join(homeDirectoryOrFailure({ homeDirectory }), ...SESSION_LOCK_DIRECTORY, SESSION_LOG_FILE),
    pid: process.pid,
    command: process.argv.slice(2, 3).join(''),
    clock,
    fileSystem,
  });
}

export function createProcessSessionLog({
  clock,
  locale,
  fileSystem,
  homeDirectory,
}: {
  clock: () => number;
  locale: string;
  fileSystem: FileSystem;
  homeDirectory: HomeDirectory;
}): SessionLog {
  return reportingFailures({
    log: {
      append: async (facts) => processSessionLogOf({ clock, fileSystem, homeDirectory }).append(facts),
      tail: async (target) => processSessionLogOf({ clock, fileSystem, homeDirectory }).tail(target),
    },
    report: (message) => process.stderr.write(`${message}\n`),
    locale,
  });
}

export const DISCARDING_SESSION_LOG: SessionLog = {
  append: async () => undefined,
  tail: async () => [],
};
