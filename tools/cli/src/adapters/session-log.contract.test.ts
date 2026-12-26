import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Clock } from '@akasha/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFakeSessionLog } from '../../test/fakes/fake-session-log';
import { isMissingFile, KeychainWriteOutcome, LockState, type AttemptFacts, type SessionLog } from '@akasha/core';
import { createSessionLog } from './session-log-adapter';

const FIXED_MILLISECONDS = 1000;
const FIXED_PID = 42;
const FIXED_COMMAND = 'login';
const CONTRACT_LINES = 5;
const LOG_FILE_NAME = 'session.log';
const OWNER_ONLY_MODE = 0o600;
const PERMISSION_BITS = 0o777;

const FIRST_ATTEMPT: AttemptFacts = {
  lockWaitMilliseconds: 0,
  lockState: LockState.Held,
  answer: 7,
  keychainWrite: KeychainWriteOutcome.Ok,
  elapsedMilliseconds: 12,
};
const SECOND_ATTEMPT: AttemptFacts = { ...FIRST_ATTEMPT, answer: null, keychainWrite: KeychainWriteOutcome.Skipped };
const THIRD_ATTEMPT: AttemptFacts = { ...FIRST_ATTEMPT, lockState: LockState.TakenOver, elapsedMilliseconds: 40 };

function describeSessionLogContract({
  name,
  createLog,
}: {
  name: string;
  createLog: (directory: string, clock: Clock) => SessionLog;
}): void {
  describe(`${name} honours the SessionLog contract`, () => {
    let directory = '';

    beforeEach(async () => {
      directory = await mkdtemp(join(tmpdir(), 'session-log-contract-'));
    });

    afterEach(async () => {
      await rm(directory, { recursive: true, force: true });
    });

    it('tails nothing before any attempt is appended', async () => {
      expect(await createLog(directory, fixedClock()).tail({ lines: CONTRACT_LINES })).toEqual([]);
    });

    it('tails appended attempts in order', async () => {
      const log = createLog(directory, fixedClock());
      await log.append(FIRST_ATTEMPT);
      await log.append(SECOND_ATTEMPT);
      const lines = await log.tail({ lines: CONTRACT_LINES });
      expect(lines.map((line) => JSON.parse(line) as unknown)).toMatchObject([FIRST_ATTEMPT, SECOND_ATTEMPT]);
    });

    it('tails only the most recent lines', async () => {
      const log = createLog(directory, fixedClock());
      await log.append(FIRST_ATTEMPT);
      await log.append(SECOND_ATTEMPT);
      await log.append(THIRD_ATTEMPT);
      const lines = await log.tail({ lines: 2 });
      expect(lines.map((line) => JSON.parse(line) as unknown)).toMatchObject([SECOND_ATTEMPT, THIRD_ATTEMPT]);
    });

    it('tails each attempt with the time, process and command it was written by', async () => {
      const log = createLog(directory, fixedClock());
      await log.append(FIRST_ATTEMPT);
      expect((await log.tail({ lines: CONTRACT_LINES })).map((line) => JSON.parse(line) as unknown)).toEqual([
        { at: new Date(FIXED_MILLISECONDS).toISOString(), pid: FIXED_PID, command: FIXED_COMMAND, ...FIRST_ATTEMPT },
      ]);
    });
  });
}

function fixedClock(): Clock {
  return { now: () => FIXED_MILLISECONDS };
}

describeSessionLogContract({
  name: 'createFakeSessionLog',
  createLog: (_directory, clock) => createFakeSessionLog({ clock, pid: FIXED_PID, command: FIXED_COMMAND }),
});
describeSessionLogContract({
  name: 'createSessionLog',
  createLog: (directory, clock) =>
    createSessionLog({
      isMissingFile,
      fileSystem: nodeFileSystemOf(),
      path: join(directory, LOG_FILE_NAME),
      pid: FIXED_PID,
      command: FIXED_COMMAND,
      clock: clock.now,
    }),
});

describe('session log on the real disk', () => {
  it('creates the log with an owner-only mode', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'session-log-mode-'));
    const path = join(directory, LOG_FILE_NAME);
    await createSessionLog({
      isMissingFile,
      fileSystem: nodeFileSystemOf(),
      path,
      pid: FIXED_PID,
      command: FIXED_COMMAND,
      clock: fixedClock().now,
    }).append(FIRST_ATTEMPT);
    expect((await stat(path)).mode & PERMISSION_BITS).toBe(OWNER_ONLY_MODE);
    await rm(directory, { recursive: true, force: true });
  });
});

describe('fake session log against the real log', () => {
  it('tails the same lines as the real log for the same attempts', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'session-log-agreement-'));
    const realLog = createSessionLog({
      isMissingFile,
      fileSystem: nodeFileSystemOf(),
      path: join(directory, LOG_FILE_NAME),
      pid: FIXED_PID,
      command: FIXED_COMMAND,
      clock: fixedClock().now,
    });
    const fakeLog = createFakeSessionLog({ clock: fixedClock(), pid: FIXED_PID, command: FIXED_COMMAND });
    await realLog.append(FIRST_ATTEMPT);
    await fakeLog.append(FIRST_ATTEMPT);
    expect(await fakeLog.tail({ lines: CONTRACT_LINES })).toEqual(await realLog.tail({ lines: CONTRACT_LINES }));
    await rm(directory, { recursive: true, force: true });
  });

  it('keeps the attempts it was given in entries', async () => {
    const fakeLog = createFakeSessionLog({ clock: fixedClock(), pid: FIXED_PID, command: FIXED_COMMAND });
    await fakeLog.append(FIRST_ATTEMPT);
    expect(fakeLog.entries).toEqual([FIRST_ATTEMPT]);
  });
});
