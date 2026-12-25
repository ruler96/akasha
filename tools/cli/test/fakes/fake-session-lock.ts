import type { Random } from '@akasha/core';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SESSION_LOCK_FILE } from '../../src/auth-constants';
import { createFileLock, type SessionLock } from '../../src/session-lock';

export const PASS_THROUGH_LOCK: SessionLock = {
  run: async (work) => work({ waitedMilliseconds: 0, isTakenOver: false }),
};

const TEMPORARY_PREFIX = 'akasha-lock-';

export async function lockPathInTemporaryDirectory(): Promise<string> {
  return join(await mkdtemp(join(tmpdir(), TEMPORARY_PREFIX)), SESSION_LOCK_FILE);
}

export async function createTemporaryLock({ clock, random }: { clock: () => number; random: Random }): Promise<SessionLock> {
  return createFileLock({ path: await lockPathInTemporaryDirectory(), clock, random });
}
