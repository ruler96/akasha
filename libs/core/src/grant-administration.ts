import type { AgentRole } from './contract';
import type { ConnectionBoxState } from './connection-boxes';

export type Connection = {
  grantId: string;
  clientName: string | null;
  clientId: string;
  redirectHost: string | null;
  role: AgentRole;
  createdAt: string;
  boxes: { state: ConnectionBoxState; boxes: string[] };
};

export type GrantAdministration = {
  connectionsOf: ({ ownerId }: { ownerId: string }) => Promise<Connection[]>;
  revokeConnection: ({ ownerId, grantId }: { ownerId: string; grantId: string }) => Promise<boolean>;
  revokeAllConnections: ({ ownerId }: { ownerId: string }) => Promise<void>;
};
