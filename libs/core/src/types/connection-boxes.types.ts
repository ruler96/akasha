import type { ConnectionBoxMode, SelectionOutcome } from '../connection-boxes';

export type ConnectionBoxSelection = { mode: ConnectionBoxMode; boxes: string[] };

export type GrantSelection = { grantId: string; selection: ConnectionBoxSelection };

export type SelectionDecision =
  | { outcome: SelectionOutcome.Stored }
  | { outcome: SelectionOutcome.BoxNotFound }
  | { outcome: SelectionOutcome.ApprovalRequired; boxesNeedingApproval: string[] };
