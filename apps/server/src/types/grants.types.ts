import { AgentRole } from '@akasha/core';

export type GrantIdentity = { clientName: string | null; role: AgentRole };

export type GrantTokenIds = { refreshTokenId?: string; previousRefreshTokenId?: string };
