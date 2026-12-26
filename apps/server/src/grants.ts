import { OAuthErrorKind, OAuthPortError, roleOfGrant, type OAuthGrant, type OAuthProviderPort } from '@akasha/core';
import { CONNECTIONS_LIMIT } from './constants';
import type { GrantIdentity, GrantRevocationPort } from './types/grants.types';
import type { AccountCapabilityPort, Connection, GrantPage } from './types/capabilities.types';

async function clientNameOf({
  lookupClient,
  clientId,
}: {
  lookupClient: OAuthProviderPort['lookupClient'];
  clientId: string;
}): Promise<string | null> {
  try {
    const client = await lookupClient({ clientId });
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
  const grants = await allItemsOf({
    page: async ({ cursor }) => {
      const { items, cursor: nextCursor } = await oauth.listUserGrants({ userId: ownerId, limit: CONNECTIONS_LIMIT, cursor });
      return { items, cursor: nextCursor };
    },
    cursor: undefined,
  });
  const grant = grants.find((item) => item.id === grantId);
  if (grant === undefined) return null;
  return { clientName: await clientNameOf({ lookupClient: oauth.lookupClient, clientId: grant.clientId }), role: roleOfGrant({ grant }) };
}

export async function allItemsOf<Item>({
  page,
  cursor,
}: {
  page: ({ cursor }: { cursor: string | undefined }) => Promise<GrantPage<Item>>;
  cursor: string | undefined;
}): Promise<Item[]> {
  const { items, cursor: nextCursor } = await page({ cursor });
  if (nextCursor === undefined) return items;
  return [...items, ...(await allItemsOf({ page, cursor: nextCursor }))];
}

export async function connectionsWithClientNamesOf({ account }: { account: AccountCapabilityPort }): Promise<Connection[]> {
  const connections = await allItemsOf({ page: ({ cursor }) => account.listConnectionPage({ cursor }), cursor: undefined });
  return Promise.all(
    connections.map(async (connection) => ({
      grantId: connection.grantId,
      clientName: await clientNameOf({ lookupClient: ({ clientId }) => account.lookupClient({ clientId }), clientId: connection.clientId }),
      clientId: connection.clientId,
      redirectHost: connection.redirectHost,
      role: connection.role,
      createdAt: connection.createdAt,
      boxes: connection.boxes,
    })),
  );
}

export async function revokeGrantWithBoxes({ revocation, grantId }: { revocation: GrantRevocationPort; grantId: string }): Promise<void> {
  await revocation.revokeGrant({ grantId });
  await revocation.deleteSelection({ grantId });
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
