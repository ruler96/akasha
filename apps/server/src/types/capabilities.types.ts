import { type AgentRole, type ConnectionBoxState, type GrantSelection, type OAuthGrant } from '@akasha/core';

export type Connection = {
  grantId: string;
  clientName: string | null;
  clientId: string;
  redirectHost: string | null;
  role: AgentRole;
  createdAt: string;
  boxes: { state: ConnectionBoxState; boxes: string[] };
};

export type GrantConnection = Omit<Connection, 'clientName'>;

export type ConnectionSources = { grants: OAuthGrant[]; selections: GrantSelection[] };

export type ConnectionSourcesPage = ConnectionSources & { cursor: string | undefined };

export type GrantPage<Item> = { items: Item[]; cursor: string | undefined };

export type PasskeyListing = { credentialIdPrefix: string; createdAt: string; lastUsedAt: string | null };
