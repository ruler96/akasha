import { AgentRole } from './contract';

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

const ALL_BOXES_OPTION = 'every non-restricted box this role allows';
const OWNER_ALL_BOXES_OPTION = 'every box, including restricted (asks for your passkey once)';

export function allBoxesOptionOf({ role }: { role: AgentRole }): string {
  if (role === AgentRole.Owner) return OWNER_ALL_BOXES_OPTION;
  return ALL_BOXES_OPTION;
}

// NB ADR 0009: this text is the whole protocol of the per-connection box question; the MCP instructions and the client harness reuse it.
export const CONNECTION_BOX_PROTOCOL = [
  'Connection boxes: on the first call of a session, call connection_setup.',
  `If its state is unanswered, ask the user once: "Are there box restrictions for this connection?" with these options: 1) no restrictions (the owner: ${OWNER_ALL_BOXES_OPTION}; any other role: ${ALL_BOXES_OPTION}), 2) only some boxes (list the boxes from connection_setup), 3) everything except some boxes.`,
  'Then call set_connection_boxes: mode all for option 1; mode selected with the chosen slugs for option 2; mode selected with every listed slug except the excluded ones for option 3.',
  'When the state is all or selected, never ask again. If the user later asks to change what this connection can reach, in any words, call set_connection_boxes.',
  'A restricted box is added only when the user opens the approval link that set_connection_boxes returns: hand the link to the user and never try to open it yourself.',
  'While the question is unanswered every tool result carries connection_setup_needed.',
].join('\n');

export function allowedBoxesOf({ selection }: { selection: ConnectionBoxSelection | null }): string[] | null {
  if (selection === null) return null;
  if (selection.mode === ConnectionBoxMode.All) return null;
  return selection.boxes;
}

export function connectionBoxStateOf({ selection }: { selection: ConnectionBoxSelection | null }): ConnectionBoxState {
  if (selection === null) return ConnectionBoxState.Unanswered;
  return STATE_OF_MODE[selection.mode];
}
