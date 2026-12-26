import { describe, expect, it } from 'vitest';
import { bookmarkBrainOf, restoreBrainOf } from '../src/brain-recovery';
import { type RecoveryEvent } from '../src/types/brain-recovery.types';
import { type RecoveryBrain } from '../src/recovery-brain-port';
import { type RecoveryEvents } from '../src/recovery-events-port';
import { BRAIN_RESTART_REASON } from '../src/constants';
import { BrainRecoveryFailure, BrainRecoveryKind, BrainRecoveryStatus } from '../src/enums';

const OWNER_ID = '5b0f1e3c-7a6d-4c1e-9f2b-3d4e5f6a7b8c';
const BOOKMARK = 'bookmark-before-migration';
const REASON = 'before the cutover';
const REQUESTED_BY = 'track-x';
const AT = '2026-12-24T10:00:00.000Z';
const EVENT_ID = 7;
const RESTART_ABORT = new Error(`Durable Object reset: ${BRAIN_RESTART_REASON}`);
const UNEXPECTED_ERROR = new Error('storage unavailable');

type Behaviour = {
  bookmarkFails?: boolean;
  armFails?: boolean;
  restartError?: Error;
};

function brainOf({ calls, behaviour }: { calls: string[]; behaviour: Behaviour }): RecoveryBrain {
  return {
    bookmark: async () => {
      calls.push('bookmark');
      if (behaviour.bookmarkFails === true) throw UNEXPECTED_ERROR;
      return BOOKMARK;
    },
    armRestore: async ({ bookmark }) => {
      calls.push(`armRestore:${bookmark}`);
      if (behaviour.armFails === true) throw UNEXPECTED_ERROR;
    },
    restart: async () => {
      calls.push('restart');
      if (behaviour.restartError !== undefined) throw behaviour.restartError;
    },
  };
}

function eventsOf({
  calls,
  recorded,
  recordFails = false,
  settleFails = false,
}: {
  calls: string[];
  recorded: RecoveryEvent[];
  recordFails?: boolean;
  settleFails?: boolean;
}): RecoveryEvents {
  return {
    ownerExists: async () => true,
    record: async (event) => {
      calls.push(`record:${event.status}`);
      if (recordFails) throw UNEXPECTED_ERROR;
      recorded.push(event);
      return EVENT_ID;
    },
    settle: async ({ status, failure }) => {
      calls.push(`settle:${status}:${failure}`);
      if (settleFails) throw UNEXPECTED_ERROR;
    },
  };
}

describe('bookmark', () => {
  it('returns the bookmark and records it as completed with the reason and the requester', async () => {
    const calls: string[] = [];
    const recorded: RecoveryEvent[] = [];
    const outcome = await bookmarkBrainOf({
      brain: brainOf({ calls, behaviour: {} }),
      events: eventsOf({ calls, recorded }),
      ownerId: OWNER_ID,
      reason: REASON,
      requestedBy: REQUESTED_BY,
      at: AT,
    });
    expect(outcome).toEqual({ status: BrainRecoveryStatus.Completed, bookmark: BOOKMARK });
    expect(recorded).toEqual([
      {
        ownerId: OWNER_ID,
        kind: BrainRecoveryKind.Bookmark,
        status: BrainRecoveryStatus.Completed,
        bookmark: BOOKMARK,
        reason: REASON,
        requestedBy: REQUESTED_BY,
        at: AT,
      },
    ]);
  });

  it('answers a failed bookmark without recording anything', async () => {
    const calls: string[] = [];
    const recorded: RecoveryEvent[] = [];
    const outcome = await bookmarkBrainOf({
      brain: brainOf({ calls, behaviour: { bookmarkFails: true } }),
      events: eventsOf({ calls, recorded }),
      ownerId: OWNER_ID,
      reason: REASON,
      requestedBy: REQUESTED_BY,
      at: AT,
    });
    expect(outcome).toEqual({ status: BrainRecoveryStatus.Failed, failure: BrainRecoveryFailure.Bookmark });
    expect(recorded).toEqual([]);
  });
});

describe('restore', () => {
  it('records the restore as armed before arming it, then completes it once the brain answers after the restart', async () => {
    const calls: string[] = [];
    const recorded: RecoveryEvent[] = [];
    const outcome = await restoreBrainOf({
      brain: brainOf({ calls, behaviour: { restartError: RESTART_ABORT } }),
      events: eventsOf({ calls, recorded }),
      ownerId: OWNER_ID,
      bookmark: BOOKMARK,
      reason: REASON,
      requestedBy: REQUESTED_BY,
      at: AT,
    });
    expect(outcome).toEqual({ status: BrainRecoveryStatus.Completed, bookmark: BOOKMARK });
    expect(calls).toEqual([
      `record:${BrainRecoveryStatus.Armed}`,
      `armRestore:${BOOKMARK}`,
      'restart',
      'bookmark',
      `settle:${BrainRecoveryStatus.Completed}:null`,
    ]);
    expect(recorded).toEqual([
      {
        ownerId: OWNER_ID,
        kind: BrainRecoveryKind.Restore,
        status: BrainRecoveryStatus.Armed,
        bookmark: BOOKMARK,
        reason: REASON,
        requestedBy: REQUESTED_BY,
        at: AT,
      },
    ]);
  });

  it('arms nothing and throws when the armed record cannot be written', async () => {
    const calls: string[] = [];
    await expect(
      restoreBrainOf({
        brain: brainOf({ calls, behaviour: {} }),
        events: eventsOf({ calls, recorded: [], recordFails: true }),
        ownerId: OWNER_ID,
        bookmark: BOOKMARK,
        reason: REASON,
        requestedBy: REQUESTED_BY,
        at: AT,
      }),
    ).rejects.toThrow(UNEXPECTED_ERROR.message);
    expect(calls).toEqual([`record:${BrainRecoveryStatus.Armed}`]);
  });

  it('answers settle when the armed restore cannot be settled, after the brain was armed', async () => {
    const calls: string[] = [];
    const outcome = await restoreBrainOf({
      brain: brainOf({ calls, behaviour: { restartError: RESTART_ABORT } }),
      events: eventsOf({ calls, recorded: [], settleFails: true }),
      ownerId: OWNER_ID,
      bookmark: BOOKMARK,
      reason: REASON,
      requestedBy: REQUESTED_BY,
      at: AT,
    });
    expect(outcome).toEqual({ status: BrainRecoveryStatus.Failed, failure: BrainRecoveryFailure.Settle });
    expect(calls).toContain(`armRestore:${BOOKMARK}`);
  });

  it('settles as failed on arm and does not restart', async () => {
    const calls: string[] = [];
    const outcome = await restoreBrainOf({
      brain: brainOf({ calls, behaviour: { armFails: true } }),
      events: eventsOf({ calls, recorded: [] }),
      ownerId: OWNER_ID,
      bookmark: BOOKMARK,
      reason: REASON,
      requestedBy: REQUESTED_BY,
      at: AT,
    });
    expect(outcome).toEqual({ status: BrainRecoveryStatus.Failed, failure: BrainRecoveryFailure.Arm });
    expect(calls).not.toContain('restart');
    expect(calls).toContain(`settle:${BrainRecoveryStatus.Failed}:${BrainRecoveryFailure.Arm}`);
  });

  it('settles as failed on an unexpected restart error, without treating it as the expected abort', async () => {
    const calls: string[] = [];
    const outcome = await restoreBrainOf({
      brain: brainOf({ calls, behaviour: { restartError: UNEXPECTED_ERROR } }),
      events: eventsOf({ calls, recorded: [] }),
      ownerId: OWNER_ID,
      bookmark: BOOKMARK,
      reason: REASON,
      requestedBy: REQUESTED_BY,
      at: AT,
    });
    expect(outcome).toEqual({ status: BrainRecoveryStatus.Failed, failure: BrainRecoveryFailure.Restart });
    expect(calls).not.toContain('bookmark');
  });

  it('settles as failed on confirm when the brain does not answer after the restart', async () => {
    const calls: string[] = [];
    const outcome = await restoreBrainOf({
      brain: brainOf({ calls, behaviour: { restartError: RESTART_ABORT, bookmarkFails: true } }),
      events: eventsOf({ calls, recorded: [] }),
      ownerId: OWNER_ID,
      bookmark: BOOKMARK,
      reason: REASON,
      requestedBy: REQUESTED_BY,
      at: AT,
    });
    expect(outcome).toEqual({ status: BrainRecoveryStatus.Failed, failure: BrainRecoveryFailure.Confirm });
    expect(calls).toContain(`settle:${BrainRecoveryStatus.Failed}:${BrainRecoveryFailure.Confirm}`);
  });
});
