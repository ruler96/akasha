import { isMissingFile, type Random, type SessionLock } from '@akasha/core';
import { createLockWorkspace } from '../fakes/fake-session-lock';
import { createFileLock } from '../../src/adapters/session-lock-adapter';
import { nodePauseOf, nodeRepeatOf } from '../../src/adapters/node-adapters';

export async function createTemporaryLock({ clock, random }: { clock: () => number; random: Random }): Promise<SessionLock> {
  const { fileSystem, path } = await createLockWorkspace();
  return createFileLock({ isMissingFile, path, fileSystem, clock, random, pause: nodePauseOf(), repeat: nodeRepeatOf() });
}
