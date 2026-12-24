import { BRAIN_RESTART_REASON } from './constants';
import { BrainRecoveryFailure, BrainRecoveryKind, BrainRecoveryStatus } from './enums';

export type RecoveryBrain = {
  bookmark: () => Promise<string>;
  armRestore: ({ bookmark }: { bookmark: string }) => Promise<void>;
  restart: () => Promise<void>;
};

export type RecoveryEvent = {
  ownerId: string;
  kind: BrainRecoveryKind;
  status: BrainRecoveryStatus;
  bookmark: string;
  reason: string;
  requestedBy: string;
  at: string;
};

export type RecoveryEvents = {
  ownerExists: ({ ownerId }: { ownerId: string }) => Promise<boolean>;
  record: (event: RecoveryEvent) => Promise<number>;
  settle: ({
    eventId,
    status,
    failure,
  }: {
    eventId: number;
    status: BrainRecoveryStatus;
    failure: BrainRecoveryFailure | null;
  }) => Promise<void>;
};

export type RecoveryOutcome =
  { status: BrainRecoveryStatus.Completed; bookmark: string } | { status: BrainRecoveryStatus.Failed; failure: BrainRecoveryFailure };

function isRestartAbortOf({ error }: { error: unknown }): boolean {
  return error instanceof Error && error.message.includes(BRAIN_RESTART_REASON);
}

export async function bookmarkBrainOf({
  brain,
  events,
  ownerId,
  reason,
  requestedBy,
  at,
}: {
  brain: RecoveryBrain;
  events: RecoveryEvents;
  ownerId: string;
  reason: string;
  requestedBy: string;
  at: string;
}): Promise<RecoveryOutcome> {
  const bookmark = await bookmarkOrNullOf({ brain });
  if (bookmark === null) return { status: BrainRecoveryStatus.Failed, failure: BrainRecoveryFailure.Bookmark };
  await events.record({
    ownerId,
    kind: BrainRecoveryKind.Bookmark,
    status: BrainRecoveryStatus.Completed,
    bookmark,
    reason,
    requestedBy,
    at,
  });
  return { status: BrainRecoveryStatus.Completed, bookmark };
}

export async function restoreBrainOf({
  brain,
  events,
  ownerId,
  bookmark,
  reason,
  requestedBy,
  at,
}: {
  brain: RecoveryBrain;
  events: RecoveryEvents;
  ownerId: string;
  bookmark: string;
  reason: string;
  requestedBy: string;
  at: string;
}): Promise<RecoveryOutcome> {
  const eventId = await events.record({
    ownerId,
    kind: BrainRecoveryKind.Restore,
    status: BrainRecoveryStatus.Armed,
    bookmark,
    reason,
    requestedBy,
    at,
  });
  const failure = await restoreFailureOf({ brain, bookmark });
  try {
    await events.settle({
      eventId,
      status: failure === null ? BrainRecoveryStatus.Completed : BrainRecoveryStatus.Failed,
      failure,
    });
  } catch {
    return { status: BrainRecoveryStatus.Failed, failure: BrainRecoveryFailure.Settle };
  }
  if (failure === null) return { status: BrainRecoveryStatus.Completed, bookmark };
  return { status: BrainRecoveryStatus.Failed, failure };
}

async function bookmarkOrNullOf({ brain }: { brain: RecoveryBrain }): Promise<string | null> {
  try {
    return await brain.bookmark();
  } catch {
    return null;
  }
}

async function restoreFailureOf({ brain, bookmark }: { brain: RecoveryBrain; bookmark: string }): Promise<BrainRecoveryFailure | null> {
  try {
    await brain.armRestore({ bookmark });
  } catch {
    return BrainRecoveryFailure.Arm;
  }
  try {
    await brain.restart();
  } catch (error) {
    return isRestartAbortOf({ error }) ? confirmationFailureOf({ brain }) : BrainRecoveryFailure.Restart;
  }
  return confirmationFailureOf({ brain });
}

async function confirmationFailureOf({ brain }: { brain: RecoveryBrain }): Promise<BrainRecoveryFailure | null> {
  const bookmark = await bookmarkOrNullOf({ brain });
  if (bookmark === null) return BrainRecoveryFailure.Confirm;
  return null;
}
