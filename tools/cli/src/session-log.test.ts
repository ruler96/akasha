import { DEFAULT_LOCALE, PORTUGUESE_LOCALE, systemClock } from '@akasha/core';
import { join, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFakeFileSystem } from '../../../libs/core/test/fake-file-system';
import { SymlinkPolicy, type FileSystem } from '@akasha/core';
import {
  createProcessSessionLog,
  createSessionLog,
  KeychainWriteOutcome,
  LockState,
  RefreshTimeout,
  reportingFailures,
} from './session-log';

const LOG_FILE_NAME = 'session.log';
const LOG_DIRECTORY = join(sep, 'akasha-log');
const TAIL_LINES = 2;
const SMALL_LOG_MAX_BYTES = 600;
const APPENDS_PAST_CAP = 20;

async function logWorkspaceOf(): Promise<{ fileSystem: FileSystem; path: string }> {
  const fileSystem = createFakeFileSystem({ clock: systemClock.now });
  await fileSystem.makeDirectory({ path: LOG_DIRECTORY, mode: null });
  return { fileSystem, path: join(LOG_DIRECTORY, LOG_FILE_NAME) };
}

async function readTextOf({ fileSystem, path }: { fileSystem: FileSystem; path: string }): Promise<string> {
  return fileSystem.readText({ path, symlinkPolicy: SymlinkPolicy.Follow });
}

const ATTEMPT = {
  lockWaitMilliseconds: 3,
  lockState: LockState.Held,
  answer: 200,
  keychainWrite: KeychainWriteOutcome.Ok,
  elapsedMilliseconds: 950,
};

describe('session log', () => {
  it('appends one JSON line per attempt with its fields', async () => {
    const { fileSystem, path } = await logWorkspaceOf();
    await createSessionLog({ fileSystem, path, pid: 42, command: 'verify', clock: systemClock.now }).append(ATTEMPT);
    const [line] = (await readTextOf({ fileSystem, path })).trim().split('\n');
    expect(JSON.parse(line ?? '')).toMatchObject({ ...ATTEMPT, pid: 42, command: 'verify', lockState: 'held', keychainWrite: 'ok' });
  });

  it('stamps each line with the time the injected clock reports', async () => {
    const { fileSystem, path } = await logWorkspaceOf();
    const at = Date.UTC(2026, 11, 22, 10);
    await createSessionLog({ fileSystem, path, pid: 1, command: 'verify', clock: () => at }).append(ATTEMPT);
    const [line] = (await readTextOf({ fileSystem, path })).trim().split('\n');
    expect(JSON.parse(String(line))).toMatchObject({ at: new Date(at).toISOString() });
  });

  it('tails the last lines and answers nothing before the first attempt', async () => {
    const { fileSystem, path } = await logWorkspaceOf();
    const log = createSessionLog({ fileSystem, path, pid: 1, command: 'whoami', clock: systemClock.now });
    expect(await log.tail({ lines: TAIL_LINES })).toEqual([]);
    await log.append({ ...ATTEMPT, answer: 400 });
    await log.append({ ...ATTEMPT, answer: 200 });
    await log.append({ ...ATTEMPT, answer: RefreshTimeout.Timeout });
    const lines = await log.tail({ lines: TAIL_LINES });
    expect(lines.map((line) => JSON.parse(line).answer)).toEqual([200, 'timeout']);
  });

  it('reports a failed append and keeps the refresh going', async () => {
    const reports: string[] = [];
    const failing = { append: () => Promise.reject(new Error('disk is full')), tail: async () => [] };
    const log = reportingFailures({ locale: DEFAULT_LOCALE, log: failing, report: (message) => reports.push(message) });
    await expect(log.append(ATTEMPT)).resolves.toBeUndefined();
    expect(reports).toEqual([expect.stringContaining('disk is full')]);
  });

  it('reports a failed append in Portuguese when the person reads Portuguese', async () => {
    const reports: string[] = [];
    const failing = { append: () => Promise.reject(new Error('disk is full')), tail: async () => [] };
    const log = reportingFailures({ locale: PORTUGUESE_LOCALE, log: failing, report: (message) => reports.push(message) });
    await log.append(ATTEMPT);
    expect(reports).toEqual(['log da sessão não gravado: disk is full']);
  });

  it('rotates the log once it passes its byte cap, so the current file stays bounded', async () => {
    const { fileSystem, path } = await logWorkspaceOf();
    const log = createSessionLog({
      fileSystem,
      path,
      pid: 1,
      command: 'whoami',
      maxBytes: SMALL_LOG_MAX_BYTES,
      clock: systemClock.now,
    });
    for (const attempt of Array.from({ length: APPENDS_PAST_CAP }, () => ATTEMPT)) await log.append(attempt);
    expect((await fileSystem.statOf({ path: `${path}.1` })).size).toBeGreaterThan(0);
    expect(await log.tail({ lines: APPENDS_PAST_CAP })).not.toHaveLength(APPENDS_PAST_CAP);
  });

  it('reports a missing home directory when the log is read, not when it is created', async () => {
    const log = createProcessSessionLog({
      fileSystem: createFakeFileSystem({ clock: systemClock.now }),
      clock: systemClock.now,
      locale: DEFAULT_LOCALE,
      homeDirectory: { path: () => null },
    });
    await expect(log.tail({ lines: 1 })).rejects.toThrow('No home directory');
  });
});
