import type { ConnectionBoxSelection } from './types/connection-boxes.types';
import type { BoxRecord } from './types/boxes.types';
import { AgentRole } from './contract';
import { ALL_BOXES_OPTION, OWNER_ALL_BOXES_OPTION } from './prompts/connection-box.prompt';
import { APPROVAL_ID_BYTES, DATABASE_TRUE } from './constants';
import { ByteEncoding, textOfBytes } from './byte-text';
import type { Random } from './random-port';

export enum ConnectionBoxMode {
  All = 'all',
  Selected = 'selected',
}

export enum ConnectionBoxState {
  Unanswered = 'unanswered',
  All = 'all',
  Selected = 'selected',
}

const STATE_OF_MODE: Record<ConnectionBoxMode, ConnectionBoxState> = {
  [ConnectionBoxMode.All]: ConnectionBoxState.All,
  [ConnectionBoxMode.Selected]: ConnectionBoxState.Selected,
};

export const CONNECTION_SETUP_HINT = {
  connection_setup_needed: true,
  next: 'Call connection_setup and ask the user once about box restrictions for this connection.',
};

export function allBoxesOptionOf({ role }: { role: AgentRole }): string {
  if (role === AgentRole.Owner) return OWNER_ALL_BOXES_OPTION;
  return ALL_BOXES_OPTION;
}

export function allowedBoxesOf({ selection }: { selection: ConnectionBoxSelection | null }): string[] | null {
  if (selection === null) return null;
  if (selection.mode === ConnectionBoxMode.All) return null;
  return selection.boxes;
}

export function connectionBoxStateOf({ selection }: { selection: ConnectionBoxSelection | null }): ConnectionBoxState {
  if (selection === null) return ConnectionBoxState.Unanswered;
  return STATE_OF_MODE[selection.mode];
}

export function generateApprovalId({ random }: { random: Random }): string {
  return textOfBytes({ bytes: random.bytes({ length: APPROVAL_ID_BYTES }), encoding: ByteEncoding.Base64Url });
}

export enum SelectionOutcome {
  Stored = 'stored',
  ApprovalRequired = 'approval_required',
  BoxNotFound = 'box_not_found',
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
