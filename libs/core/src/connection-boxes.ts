import { AgentRole } from './contract';
import type { GrantSelection } from './types/connection-boxes.types';
import { ALL_BOXES_OPTION, OWNER_ALL_BOXES_OPTION } from './prompts/connection-box.prompt';

export enum ConnectionBoxMode {
  All = 'all',
  Selected = 'selected',
}

export enum ConnectionBoxState {
  Unanswered = 'unanswered',
  All = 'all',
  Selected = 'selected',
}

export type ConnectionBoxSelection = { mode: ConnectionBoxMode; boxes: string[] };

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
