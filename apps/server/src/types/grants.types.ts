import type { AgentRole } from '@akasha/core';

export type GrantIdentity = { clientName: string | null; role: AgentRole };
type GrantTokenIds = { refreshTokenId?: string; previousRefreshTokenId?: string };
export type GrantStore = {
  refreshTokenIdsOf: (input: { ownerId: string; grantId: string }) => Promise<GrantTokenIds | null>;
};
