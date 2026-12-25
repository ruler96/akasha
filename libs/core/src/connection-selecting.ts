import type { BoxRecord } from './boxes';
import type { ConnectionBoxSelection } from './connection-boxes';
import type { AgentRole } from './contract';

export enum SelectionOutcome {
  Stored = 'stored',
  ApprovalRequired = 'approval_required',
  BoxNotFound = 'box_not_found',
}

export type SelectionResult =
  | { outcome: SelectionOutcome.Stored }
  | { outcome: SelectionOutcome.BoxNotFound }
  | { outcome: SelectionOutcome.ApprovalRequired; approvalUrl: string; boxesNeedingApproval: string[] };

export type ConnectionSelecting = {
  select: ({
    ownerId,
    grantId,
    selection,
    foundBoxes,
    role,
  }: {
    ownerId: string;
    grantId: string;
    selection: ConnectionBoxSelection;
    foundBoxes: BoxRecord[];
    role: AgentRole;
  }) => Promise<SelectionResult>;
};
