import { systemClock, type Random } from '@akasha/core';
import { dirname, join, sep } from 'node:path';
import { SESSION_LOCK_FILE } from '../../src/auth-constants';
import type { FileSystem } from '@akasha/core';
import { createFileLock } from '../../src/session-lock';
import type { SessionLock } from '../../src/session-lock';
import { createFakeFileSystem } from '../../../../libs/core/test/fake-file-system';

export const PASS_THROUGH_LOCK: SessionLock = {
  run: async (work) => work({ waitedMilliseconds: 0, isTakenOver: false }),
};

export function createSerialLock(): SessionLock {
  let queue: Promise<unknown> = Promise.resolve();
  return {
    run: (work) => {
      const result = queue.then(() => work({ waitedMilliseconds: 0, isTakenOver: false }));
      queue = result.catch(() => undefined);
      return result;
    },
  };
}

const LOCK_DIRECTORY = join(sep, 'akasha-lock');

export async function createLockWorkspace(): Promise<{ fileSystem: FileSystem; path: string }> {
  const fileSystem = createFakeFileSystem({ clock: systemClock.now });
  const path = join(LOCK_DIRECTORY, SESSION_LOCK_FILE);
  await fileSystem.makeDirectory({ path: dirname(path), mode: null });
  return { fileSystem, path };
}

export async function createTemporaryLock({ clock, random }: { clock: () => number; random: Random }): Promise<SessionLock> {
  const { fileSystem, path } = await createLockWorkspace();
  return createFileLock({ path, fileSystem, clock, random });
}
