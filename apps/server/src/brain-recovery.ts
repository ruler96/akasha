import { BrainRecoveryKind } from './enums';

export type RecoveryBrain = {
  bookmark: () => Promise<string>;
  armRestore: ({ bookmark }: { bookmark: string }) => Promise<void>;
  restart: () => Promise<void>;
};

export type RecoveryEvent = { ownerId: string; kind: BrainRecoveryKind; bookmark: string; reason: string; at: string };

export type RecoveryEvents = {
  ownerExists: ({ ownerId }: { ownerId: string }) => Promise<boolean>;
  record: (event: RecoveryEvent) => Promise<void>;
};

export async function bookmarkBrainOf({
  brain,
  events,
  ownerId,
  reason,
  at,
}: {
  brain: RecoveryBrain;
  events: RecoveryEvents;
  ownerId: string;
  reason: string;
  at: string;
}): Promise<string> {
  const bookmark = await brain.bookmark();
  await events.record({ ownerId, kind: BrainRecoveryKind.Bookmark, bookmark, reason, at });
  return bookmark;
}

export async function restoreBrainOf({
  brain,
  events,
  ownerId,
  bookmark,
  reason,
  at,
}: {
  brain: RecoveryBrain;
  events: RecoveryEvents;
  ownerId: string;
  bookmark: string;
  reason: string;
  at: string;
}): Promise<void> {
  await brain.armRestore({ bookmark });
  await events.record({ ownerId, kind: BrainRecoveryKind.Restore, bookmark, reason, at });
  await brain.restart().catch(() => undefined);
}
