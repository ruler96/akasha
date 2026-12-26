import {
  AgentRole,
  boxesOfSelection,
  ConnectionBoxMode,
  DATABASE_TRUE,
  type BoxRecord,
  type ConnectionBoxSelection,
  type Random,
} from '@akasha/core';
import { APPROVAL_ID_BYTES } from './constants';
import { base64UrlOf } from './base64-url';

export function generateApprovalId({ random }: { random: Random }): string {
  return base64UrlOf({ bytes: random.bytes({ length: APPROVAL_ID_BYTES }) });
}

export enum SelectionOutcome {
  Stored = 'stored',
  ApprovalRequired = 'approval_required',
  BoxNotFound = 'box_not_found',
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
