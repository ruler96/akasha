import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFakeSessionLog } from './fake-session-log';
import { createSessionLog, KeychainWriteOutcome, LockState } from './session-log';

const FIXED_MILLISECONDS = 1000;
const FIXED_PID = 42;
const FIXED_COMMAND = 'login';
const TAIL_LINES = 10;
const LOG_FILE_NAME = 'session.log';
const ATTEMPT = {
  lockWaitMilliseconds: 0,
  lockState: LockState.Held,
  answer: null,
  keychainWrite: KeychainWriteOutcome.Skipped,
  elapsedMilliseconds: 5,
};

describe('the fake session log', () => {
  it('tails persisted lines that carry the time, process and command like the real log', async () => {
    const log = createFakeSessionLog({ clock: { now: () => FIXED_MILLISECONDS }, pid: FIXED_PID, command: FIXED_COMMAND });
    await log.append(ATTEMPT);
    const persisted = await log.tail({ lines: TAIL_LINES });
    expect(persisted.map((line) => JSON.parse(line))).toEqual([
      {
        at: new Date(FIXED_MILLISECONDS).toISOString(),
        pid: FIXED_PID,
        command: FIXED_COMMAND,
        ...ATTEMPT,
      },
    ]);
  });

  it('tails the same lines as the real log for the same attempts', async () => {
    const clock = { now: () => FIXED_MILLISECONDS };
    const realLog = createSessionLog({
      path: join(await mkdtemp(join(tmpdir(), 'akasha-log-')), LOG_FILE_NAME),
      pid: FIXED_PID,
      command: FIXED_COMMAND,
      clock: clock.now,
    });
    const fakeLog = createFakeSessionLog({ clock, pid: FIXED_PID, command: FIXED_COMMAND });
    await realLog.append(ATTEMPT);
    await fakeLog.append(ATTEMPT);
    expect(await fakeLog.tail({ lines: TAIL_LINES })).toEqual(await realLog.tail({ lines: TAIL_LINES }));
  });

  it('keeps the attempts it was given in entries', async () => {
    const log = createFakeSessionLog({ clock: { now: () => FIXED_MILLISECONDS }, pid: FIXED_PID, command: FIXED_COMMAND });
    await log.append(ATTEMPT);
    expect(log.entries).toEqual([ATTEMPT]);
  });
});
