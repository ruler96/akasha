export const ALL_BOXES_OPTION = 'every non-restricted box this role allows';
export const OWNER_ALL_BOXES_OPTION = 'every box, including restricted (asks for your passkey once)';

// NB ADR 0009: this text is the whole protocol of the per-connection box question; the MCP instructions and the client harness reuse it.
export const CONNECTION_BOX_PROTOCOL = [
  'Connection boxes: on the first call of a session, call connection_setup.',
  `If its state is unanswered, ask the user once: "Are there box restrictions for this connection?" with these options: 1) no restrictions (the owner: ${OWNER_ALL_BOXES_OPTION}; any other role: ${ALL_BOXES_OPTION}), 2) only some boxes (list the boxes from connection_setup), 3) everything except some boxes.`,
  'Then call set_connection_boxes: mode all for option 1; mode selected with the chosen slugs for option 2; mode selected with every listed slug except the excluded ones for option 3.',
  'When the state is all or selected, never ask again. If the user later asks to change what this connection can reach, in any words, call set_connection_boxes.',
  'A restricted box is added only when the user opens the approval link that set_connection_boxes returns: hand the link to the user and never try to open it yourself.',
  'While the question is unanswered every tool result carries connection_setup_needed.',
].join('\n');
