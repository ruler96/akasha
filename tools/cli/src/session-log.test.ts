import { DEFAULT_LOCALE, PORTUGUESE_LOCALE, systemClock } from '@akasha/core';
import { mkdtemp, readFile, stat } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  createProcessSessionLog,
  createSessionLog,
  KeychainWriteOutcome,
  LockState,
  RefreshTimeout,
  reportingFailures,
} from './session-log';

vi.mock('node:os', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:os')>();
  return { ...original, homedir: vi.fn(original.homedir) };
});

const LOG_FILE_NAME = 'session.log';
const OWNER_ONLY_MODE = 0o600;
const PERMISSION_BITS = 0o777;
const TAIL_LINES = 2;
const SMALL_LOG_MAX_BYTES = 600;
const APPENDS_PAST_CAP = 20;

async function logPathInTemporaryDirectory(): Promise<string> {
  return join(await mkdtemp(join(tmpdir(), 'akasha-log-')), LOG_FILE_NAME);
}

const ATTEMPT = {
  lockWaitMilliseconds: 3,
  lockState: LockState.Held,
  answer: 200,
  keychainWrite: KeychainWriteOutcome.Ok,
  elapsedMilliseconds: 950,
};

describe('session log', () => {
  it('appends one JSON line per attempt with its fields and an owner-only mode', async () => {
    const path = await logPathInTemporaryDirectory();
    await createSessionLog({ path, pid: 42, command: 'verify', clock: systemClock.now }).append(ATTEMPT);
    const [line] = (await readFile(path, 'utf8')).trim().split('\n');
    expect(JSON.parse(line ?? '')).toMatchObject({ ...ATTEMPT, pid: 42, command: 'verify', lockState: 'held', keychainWrite: 'ok' });
    expect((await stat(path)).mode & PERMISSION_BITS).toBe(OWNER_ONLY_MODE);
  });

  it('stamps each line with the time the injected clock reports', async () => {
    const path = await logPathInTemporaryDirectory();
    const at = Date.UTC(2026, 11, 22, 10);
    await createSessionLog({ path, pid: 1, command: 'verify', clock: () => at }).append(ATTEMPT);
    const [line] = (await readFile(path, 'utf8')).trim().split('\n');
    expect(JSON.parse(String(line))).toMatchObject({ at: new Date(at).toISOString() });
  });

  it('tails the last lines and answers nothing before the first attempt', async () => {
    const path = await logPathInTemporaryDirectory();
    const log = createSessionLog({ path, pid: 1, command: 'whoami', clock: systemClock.now });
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
    const directory = await mkdtemp(join(tmpdir(), 'akasha-log-'));
    const path = join(directory, 'session.log');
    const log = createSessionLog({ path, pid: 1, command: 'whoami', maxBytes: SMALL_LOG_MAX_BYTES, clock: systemClock.now });
    for (const attempt of Array.from({ length: APPENDS_PAST_CAP }, () => ATTEMPT)) await log.append(attempt);
    expect((await stat(`${path}.1`)).size).toBeGreaterThan(0);
    expect(await log.tail({ lines: APPENDS_PAST_CAP })).not.toHaveLength(APPENDS_PAST_CAP);
  });

  it('does not resolve the home directory until a log line is written or read', async () => {
    vi.mocked(homedir).mockImplementationOnce(() => {
      throw new Error('uv_os_homedir ENOENT');
    });
    const log = createProcessSessionLog({ clock: systemClock.now, locale: DEFAULT_LOCALE });
    expect(log).toBeDefined();
    expect(vi.mocked(homedir)).not.toHaveBeenCalled();
  });
});
