import { type BrainRecoveryFailure, type BrainRecoveryStatus } from './enums';
import { type RecoveryEvent } from './types/brain-recovery.types';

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
