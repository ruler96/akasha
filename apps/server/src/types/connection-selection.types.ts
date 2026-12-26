import { type ConnectionBoxSelection } from '@akasha/core';

export type ApprovalRecord = { id: string; grantId: string; ownerId: string; selection: ConnectionBoxSelection };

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
