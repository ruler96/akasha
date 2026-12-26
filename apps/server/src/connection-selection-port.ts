import { type ConnectionBoxSelection, type GrantSelection } from '@akasha/core';
import { type ApprovalRecord, type ApprovalInsert, type SelectionSave, type ApprovalApplication } from './types/connection-selection.types';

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
