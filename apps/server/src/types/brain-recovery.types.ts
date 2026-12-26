import { BrainRecoveryFailure, BrainRecoveryKind, BrainRecoveryStatus } from '../enums';

export type RecoveryEvent = {
  ownerId: string;
  kind: BrainRecoveryKind;
  status: BrainRecoveryStatus;
  bookmark: string;
  reason: string;
  requestedBy: string;
  at: string;
};

export type RecoveryOutcome =
  { status: BrainRecoveryStatus.Completed; bookmark: string } | { status: BrainRecoveryStatus.Failed; failure: BrainRecoveryFailure };
