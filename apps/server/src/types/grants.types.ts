import { AgentRole } from '@akasha/core';

export type GrantIdentity = { clientName: string | null; role: AgentRole };

export type GrantTokenIds = { refreshTokenId?: string; previousRefreshTokenId?: string };

export type GrantStore = {
  storedGrantOf: ({ key }: { key: string }) => Promise<unknown>;
};

export type GrantRevocationPort = {
  revokeGrant: ({ grantId }: { grantId: string }) => Promise<void>;
  deleteSelection: ({ grantId }: { grantId: string }) => Promise<void>;
};
