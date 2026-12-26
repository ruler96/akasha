export const CONNECTION_SETUP_DESCRIPTION =
  'Call this first in every session. Returns whether the user already answered the box question for this connection (unanswered, all or selected), the boxes to choose from, and the current selection. If unanswered, ask the user once, then call set_connection_boxes.';

export const SET_CONNECTION_BOXES_DESCRIPTION =
  'Records which boxes this connection may reach: mode all (every non-restricted box the role allows) or mode selected with the box slugs. Call it once the user answers the box question, and again whenever the user asks to change this connection access. Any box that is not plainly available to this connection, and any widening of an owner selection, stores nothing and returns an approval link the user must open.';
