import type { BrainRecoveryKind, BrainRecoveryStatus, BrainRecoveryFailure } from '../enums';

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
