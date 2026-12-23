import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { systemClock } from '@akasha/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFakeSessionLog } from './fake-session-log';
import { KeychainWriteOutcome, LockState, createSessionLog, type AttemptFacts, type SessionLog } from './session-log';

const FIRST_ATTEMPT: AttemptFacts = {
  lockWaitMilliseconds: 0,
  lockState: LockState.Held,
  answer: 7,
  keychainWrite: KeychainWriteOutcome.Ok,
  elapsedMilliseconds: 12,
};
const SECOND_ATTEMPT: AttemptFacts = { ...FIRST_ATTEMPT, answer: null, keychainWrite: KeychainWriteOutcome.Skipped };
const THIRD_ATTEMPT: AttemptFacts = { ...FIRST_ATTEMPT, lockState: LockState.TakenOver, elapsedMilliseconds: 40 };

function describeSessionLogContract({ name, createLog }: { name: string; createLog: (directory: string) => SessionLog }): void {
  describe(`${name} honours the SessionLog contract`, () => {
    let directory = '';

    beforeEach(async () => {
      directory = await mkdtemp(join(tmpdir(), 'session-log-contract-'));
    });

    afterEach(async () => {
      await rm(directory, { recursive: true, force: true });
    });

    it('tails nothing before any attempt is appended', async () => {
      expect(await createLog(directory).tail({ lines: 5 })).toEqual([]);
    });

    it('tails appended attempts in order', async () => {
      const log = createLog(directory);
      await log.append(FIRST_ATTEMPT);
      await log.append(SECOND_ATTEMPT);
      const lines = await log.tail({ lines: 5 });
      expect(lines.map((line) => JSON.parse(line) as unknown)).toMatchObject([FIRST_ATTEMPT, SECOND_ATTEMPT]);
    });

    it('tails only the most recent lines', async () => {
      const log = createLog(directory);
      await log.append(FIRST_ATTEMPT);
      await log.append(SECOND_ATTEMPT);
      await log.append(THIRD_ATTEMPT);
      const lines = await log.tail({ lines: 2 });
      expect(lines.map((line) => JSON.parse(line) as unknown)).toMatchObject([SECOND_ATTEMPT, THIRD_ATTEMPT]);
    });
  });
}

describeSessionLogContract({ name: 'createFakeSessionLog', createLog: () => createFakeSessionLog() });
describeSessionLogContract({
  name: 'createSessionLog',
  createLog: (directory) => createSessionLog({ path: join(directory, 'session.log'), pid: 1, command: 'contract', clock: systemClock.now }),
});
