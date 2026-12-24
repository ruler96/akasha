import { AgentRole, ConnectionBoxMode, DATABASE_TRUE, type BoxRecord, type ConnectionBoxSelection, type Random } from '@akasha/core';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { APPROVAL_ID_BYTES } from './constants';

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

export function generateApprovalId({ random }: { random: Random }): string {
  return isoBase64URL.fromBuffer(random.bytes({ length: APPROVAL_ID_BYTES }));
}

export enum SelectionOutcome {
  Stored = 'stored',
  ApprovalRequired = 'approval_required',
  BoxNotFound = 'box_not_found',
}

export type SelectionResult =
  | { outcome: SelectionOutcome.Stored }
  | { outcome: SelectionOutcome.BoxNotFound }
  | { outcome: SelectionOutcome.ApprovalRequired; approvalUrl: string; boxesNeedingApproval: string[] };

export function selectionOfGrant({
  selections,
  grantId,
}: {
  selections: GrantSelection[];
  grantId: string;
}): ConnectionBoxSelection | null {
  const found = selections.find((candidate) => candidate.grantId === grantId);
  if (found === undefined) return null;
  return found.selection;
}

export function boxesOfSelection({ selection }: { selection: ConnectionBoxSelection | null }): string[] {
  if (selection === null) return [];
  return selection.boxes;
}

export function isWidening({ stored, selection }: { stored: ConnectionBoxSelection | null; selection: ConnectionBoxSelection }): boolean {
  if (stored !== null && stored.mode === ConnectionBoxMode.All) return false;
  if (selection.mode === ConnectionBoxMode.All) return true;
  if (stored === null) return false;
  return selection.boxes.some((slug) => !stored.boxes.includes(slug));
}

export function isSelectedOwner({ role, selection }: { role: AgentRole; selection: ConnectionBoxSelection | null }): boolean {
  return role === AgentRole.Owner && selection !== null && selection.mode === ConnectionBoxMode.Selected;
}

// NB ADR 0009: a selected owner connection discovers only unrestricted, unarchived boxes and the ones it already holds; every other slug is treated like one that does not exist.
export function isDiscoverableBox({ box, selection }: { box: BoxRecord; selection: ConnectionBoxSelection | null }): boolean {
  const isOpen = box.restricted !== DATABASE_TRUE && box.archivedAt === null;
  return isOpen || boxesOfSelection({ selection }).includes(box.slug);
}
