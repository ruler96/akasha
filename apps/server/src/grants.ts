import { AgentRole, OAuthErrorKind, OAuthPortError, type OAuthGrant, type OAuthProviderPort } from '@akasha/core';
import { z } from 'zod';
import { CONNECTIONS_LIMIT } from './constants';
import type { ConnectionSelectionStore } from './connection-selection';

export type GrantIdentity = { clientName: string | null; role: AgentRole };

const grantMetadataSchema = z.object({ role: z.enum(AgentRole) });

export function roleOfGrant({ grant }: { grant: OAuthGrant }): AgentRole {
  return grantMetadataSchema.parse(grant.metadata).role;
}

export async function clientNameOf({ oauth, clientId }: { oauth: OAuthProviderPort; clientId: string }): Promise<string | null> {
  try {
    const client = await oauth.lookupClient({ clientId });
    if (client === null || client.clientName === undefined) return null;
    return client.clientName;
  } catch (error) {
    if (error instanceof OAuthPortError && error.kind === OAuthErrorKind.ClientMetadataUnavailable) return null;
    throw error;
  }
}

export async function grantIdentityOf({
  oauth,
  ownerId,
  grantId,
}: {
  oauth: OAuthProviderPort;
  ownerId: string;
  grantId: string;
}): Promise<GrantIdentity | null> {
  const { items } = await oauth.listUserGrants({ userId: ownerId, limit: CONNECTIONS_LIMIT });
  const grant = items.find((item) => item.id === grantId);
  if (grant === undefined) return null;
  return { clientName: await clientNameOf({ oauth, clientId: grant.clientId }), role: roleOfGrant({ grant }) };
}

export async function revokeGrantWithBoxes({
  oauth,
  selections,
  grantId,
  ownerId,
}: {
  oauth: OAuthProviderPort;
  selections: ConnectionSelectionStore;
  grantId: string;
  ownerId: string;
}): Promise<void> {
  await oauth.revokeGrant({ grantId, userId: ownerId });
  await selections.deleteSelection({ grantId });
}

export enum GrantStoreFailure {
  Unavailable = 'unavailable',
  Malformed = 'malformed',
}

export class GrantStoreError extends Error {
  readonly failure: GrantStoreFailure;

  constructor({ failure }: { failure: GrantStoreFailure }) {
    super(failure);
    this.failure = failure;
  }
}

type GrantTokenIds = { refreshTokenId?: string; previousRefreshTokenId?: string };

export type GrantStore = {
  refreshTokenIdsOf: (input: { ownerId: string; grantId: string }) => Promise<GrantTokenIds | null>;
};
