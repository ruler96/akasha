import { describe, expect, it } from 'vitest';
import { allowedBoxesOf, connectionBoxStateOf, ConnectionBoxMode, ConnectionBoxState } from './connection-boxes';
import { CONNECTION_BOX_PROTOCOL } from './prompts/connection-box.prompt';

describe('connection box selection', () => {
  it('an unanswered connection reaches every non-restricted box and reports the unanswered state', () => {
    expect(allowedBoxesOf({ selection: null })).toBeNull();
    expect(connectionBoxStateOf({ selection: null })).toBe(ConnectionBoxState.Unanswered);
  });

  it('mode all is the null set and mode selected is the stored list', () => {
    expect(allowedBoxesOf({ selection: { mode: ConnectionBoxMode.All, boxes: [] } })).toBeNull();
    expect(allowedBoxesOf({ selection: { mode: ConnectionBoxMode.Selected, boxes: ['career'] } })).toEqual(['career']);
    expect(connectionBoxStateOf({ selection: { mode: ConnectionBoxMode.All, boxes: [] } })).toBe(ConnectionBoxState.All);
    expect(connectionBoxStateOf({ selection: { mode: ConnectionBoxMode.Selected, boxes: ['career'] } })).toBe(ConnectionBoxState.Selected);
  });

  it('the protocol names both tools, the three options and the never-ask-again rule', () => {
    expect(CONNECTION_BOX_PROTOCOL).toContain('connection_setup');
    expect(CONNECTION_BOX_PROTOCOL).toContain('set_connection_boxes');
    expect(CONNECTION_BOX_PROTOCOL).toContain('1) no restrictions');
    expect(CONNECTION_BOX_PROTOCOL).toContain('2) only some boxes');
    expect(CONNECTION_BOX_PROTOCOL).toContain('3) everything except some boxes');
    expect(CONNECTION_BOX_PROTOCOL).toContain('never ask again');
  });
});
