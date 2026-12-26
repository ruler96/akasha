import type { ConnectionBoxMode } from '../connection-boxes';

export type ConnectionBoxSelection = { mode: ConnectionBoxMode; boxes: string[] };

export type GrantSelection = { grantId: string; selection: ConnectionBoxSelection };
