import { describe, expect, it } from 'vitest';
import { bookmarkBrainOf, restoreBrainOf, type RecoveryBrain, type RecoveryEvent, type RecoveryEvents } from '../src/brain-recovery';
import { BrainRecoveryKind } from '../src/enums';

const OWNER_ID = '5b0f1e3c-7a6d-4c1e-9f2b-3d4e5f6a7b8c';
const BOOKMARK = 'bookmark-before-migration';
const REASON = 'before the cutover';
const AT = '2026-12-24T10:00:00.000Z';

function brainOf({ calls, failRestart = false }: { calls: string[]; failRestart?: boolean }): RecoveryBrain {
  return {
    bookmark: async () => {
      calls.push('bookmark');
      return BOOKMARK;
    },
    armRestore: async ({ bookmark }) => {
      calls.push(`armRestore:${bookmark}`);
    },
    restart: async () => {
      calls.push('restart');
      if (failRestart) throw new Error('reset');
    },
  };
}

function eventsOf({ calls, recorded }: { calls: string[]; recorded: RecoveryEvent[] }): RecoveryEvents {
  return {
    ownerExists: async () => true,
    record: async (event) => {
      calls.push(`record:${event.kind}`);
      recorded.push(event);
    },
  };
}

describe('brain recovery', () => {
  it('returns the bookmark of the brain and records it with its reason and instant', async () => {
    const calls: string[] = [];
    const recorded: RecoveryEvent[] = [];
    const bookmark = await bookmarkBrainOf({
      brain: brainOf({ calls }),
      events: eventsOf({ calls, recorded }),
      ownerId: OWNER_ID,
      reason: REASON,
      at: AT,
    });
    expect(bookmark).toBe(BOOKMARK);
    expect(recorded).toEqual([{ ownerId: OWNER_ID, kind: BrainRecoveryKind.Bookmark, bookmark: BOOKMARK, reason: REASON, at: AT }]);
  });

  it('arms the restore, records it, and only then restarts the brain', async () => {
    const calls: string[] = [];
    const recorded: RecoveryEvent[] = [];
    await restoreBrainOf({
      brain: brainOf({ calls }),
      events: eventsOf({ calls, recorded }),
      ownerId: OWNER_ID,
      bookmark: BOOKMARK,
      reason: REASON,
      at: AT,
    });
    expect(calls).toEqual([`armRestore:${BOOKMARK}`, `record:${BrainRecoveryKind.Restore}`, 'restart']);
    expect(recorded).toEqual([{ ownerId: OWNER_ID, kind: BrainRecoveryKind.Restore, bookmark: BOOKMARK, reason: REASON, at: AT }]);
  });

  it('resolves the restore when the restart resets the brain, which is its purpose', async () => {
    const calls: string[] = [];
    await expect(
      restoreBrainOf({
        brain: brainOf({ calls, failRestart: true }),
        events: eventsOf({ calls, recorded: [] }),
        ownerId: OWNER_ID,
        bookmark: BOOKMARK,
        reason: REASON,
        at: AT,
      }),
    ).resolves.toBeUndefined();
    expect(calls).toContain('restart');
  });
});
