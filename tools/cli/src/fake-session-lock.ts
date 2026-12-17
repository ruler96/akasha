import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SESSION_LOCK_FILE } from './auth-constants';
import { createFileLock, type SessionLock } from './session-lock';

const TEMPORARY_PREFIX = 'akasha-lock-';

export async function lockPathInTemporaryDirectory(): Promise<string> {
  return join(await mkdtemp(join(tmpdir(), TEMPORARY_PREFIX)), SESSION_LOCK_FILE);
}

export async function createTemporaryLock(): Promise<SessionLock> {
  return createFileLock({ path: await lockPathInTemporaryDirectory() });
}
