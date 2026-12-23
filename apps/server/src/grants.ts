import { AgentRole } from '@akasha/core';
import { CimdFetchError, type GrantSummary, type OAuthHelpers } from '@cloudflare/workers-oauth-provider';
import { z } from 'zod';
import { CONNECTIONS_LIMIT } from './constants';
import type { ConnectionSelectionStore } from './connection-selection';

export type GrantIdentity = { clientName: string | null; role: AgentRole };

const grantMetadataSchema = z.object({ role: z.enum(AgentRole) });

export function roleOfGrant({ grant }: { grant: GrantSummary }): AgentRole {
  return grantMetadataSchema.parse(grant.metadata).role;
}

export async function clientNameOf({ helpers, clientId }: { helpers: OAuthHelpers; clientId: string }): Promise<string | null> {
  try {
    const client = await helpers.lookupClient(clientId);
    if (client === null || client.clientName === undefined) return null;
    return client.clientName;
  } catch (error) {
    if (error instanceof CimdFetchError) return null;
    throw error;
  }
}

export async function grantIdentityOf({
  helpers,
  ownerId,
  grantId,
}: {
  helpers: OAuthHelpers;
  ownerId: string;
  grantId: string;
}): Promise<GrantIdentity | null> {
  const { items } = await helpers.listUserGrants(ownerId, { limit: CONNECTIONS_LIMIT });
  const grant = items.find((item) => item.id === grantId);
  if (grant === undefined) return null;
  return { clientName: await clientNameOf({ helpers, clientId: grant.clientId }), role: roleOfGrant({ grant }) };
}

export async function revokeGrantWithBoxes({
  helpers,
  selections,
  grantId,
  ownerId,
}: {
  helpers: OAuthHelpers;
  selections: ConnectionSelectionStore;
  grantId: string;
  ownerId: string;
}): Promise<void> {
  await helpers.revokeGrant(grantId, ownerId);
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
