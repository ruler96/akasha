import { type ConnectionBoxSelection } from '@akasha/core';
import { SelectionOutcome } from '../connection-selection';

export type ApprovalRecord = { id: string; grantId: string; ownerId: string; selection: ConnectionBoxSelection };

export type GrantSelection = { grantId: string; selection: ConnectionBoxSelection };

export type ApprovalInsert = {
  id: string;
  grantId: string;
  ownerId: string;
  selection: ConnectionBoxSelection;
  at: string;
  expiresAt: string;
};

export type SelectionSave = { grantId: string; ownerId: string; selection: ConnectionBoxSelection; at: string };

export type ApprovalApplication = { approval: ApprovalRecord; selection: ConnectionBoxSelection; at: string };

export type ConnectionSelectionStore = {
  findSelection(input: { grantId: string }): Promise<ConnectionBoxSelection | null>;
  listSelections(input: { ownerId: string }): Promise<GrantSelection[]>;
  saveSelection(input: SelectionSave): Promise<void>;
  deleteSelection(input: { grantId: string }): Promise<void>;
  createApproval(input: ApprovalInsert): Promise<void>;
  findOpenApproval(input: { id: string; at: string }): Promise<ApprovalRecord | null>;
  approveSelection(input: ApprovalApplication): Promise<boolean>;
  consumeApproval(input: { approval: ApprovalRecord; at: string }): Promise<boolean>;
};

export type SelectionResult =
  | { outcome: SelectionOutcome.Stored }
  | { outcome: SelectionOutcome.BoxNotFound }
  | { outcome: SelectionOutcome.ApprovalRequired; approvalUrl: string; boxesNeedingApproval: string[] };
