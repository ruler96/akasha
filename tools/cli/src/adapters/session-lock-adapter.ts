import {
  createFileSessionLock,
  requiredHomeDirectoryOf,
  type FileSessionLockSettings,
  type FileSystem,
  type HomeDirectory,
  type Pause,
  type Random,
  type Repeat,
  type SessionLock,
} from '@akasha/core';
import { dirname, join } from 'node:path';
import { SESSION_LOCK_DIRECTORY, SESSION_LOCK_FILE } from '../auth-constants';

export function createFileLock(settings: Omit<FileSessionLockSettings, 'directoryPath'>): SessionLock {
  return createFileSessionLock({ ...settings, directoryPath: dirname(settings.path) });
}

function processLockPathOf({ homeDirectory }: { homeDirectory: HomeDirectory }): string {
  return join(requiredHomeDirectoryOf({ homeDirectory }), ...SESSION_LOCK_DIRECTORY, SESSION_LOCK_FILE);
}

export function createProcessLock({
  clock,
  random,
  fileSystem,
  homeDirectory,
  pause,
  repeat,
}: {
  clock: () => number;
  random: Random;
  fileSystem: FileSystem;
  homeDirectory: HomeDirectory;
  pause: Pause;
  repeat: Repeat;
}): SessionLock {
  return {
    async run(work) {
      return createFileLock({ path: processLockPathOf({ homeDirectory }), fileSystem, clock, random, pause, repeat }).run(work);
    },
  };
}
